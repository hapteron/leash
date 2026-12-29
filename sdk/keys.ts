import { secp256k1 } from '@noble/curves/secp256k1.js'
import {
  Algorithm,
  Group as Several,
  Kind,
  Place,
  authorityOf,
  load,
  proofOf,
  type Bytes,
  type Data,
  type Signer,
} from 'hapteron'
import {
  bytesToHex,
  concat,
  encodeAbiParameters,
  getAddress,
  getCreate2Address,
  getCreateAddress,
  hashMessage,
  hashTypedData,
  hexToBytes,
  keccak256,
  numberToHex,
  pad,
  stringToHex,
  zeroHash,
  type Address,
  type Hex,
} from 'viem'
import { signerGroupCode } from './abi.ts'
import type { VaultId } from './request.ts'

// The library is WebAssembly and has to be loaded once. Whoever imports the SDK can use it at once.
await load()

/**
 * Keys are those of the Hapteron library: `Key` in this program, `Remote` in another process, or an object of your own.
 * Several of them make a `Group`, and `walletKey` turns an ordinary wallet into a key. Take all of these names from here: a `Key`
 * of another copy of the library does not work.
 *
 *     const owner = new Group(2, [new Key(Algorithm.ML_DSA_65, one), new Key(Algorithm.SLH_DSA_SHA2_128S, other)])
 *     const agent = await Remote.open('/run/hapteron.sock', 'agent')
 *
 * In a vault, a node belongs to an account on the chain. Every key stands for one account: see `accountOf`.
 */
export { Algorithm, Key, Kind, Place, Reason, Refused, authorityOf, proofOf, type Signer } from 'hapteron'

/** The domain for which requests are signed. A process that keeps a key for requests has to be started for it. */
export const REQUESTS = 'leash'
const requests = new Place(REQUESTS)

/**
 * An ordinary account stands in an authority under this number, with the address as its public key. The chain never sees this
 * number, only the address. Hapteron leaves such numbers to applications.
 */
export const ACCOUNT = -70110

export type ForwardRequest = {
  from: Address
  to: Address
  value: bigint
  gas: bigint
  nonce: bigint
  deadline: number
  data: Hex
}
const REQUEST_TYPES = {
  ForwardRequest: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'gas', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint48' },
    { name: 'data', type: 'bytes' },
  ],
} as const

/** A request in the form in which wallets show and sign it (EIP-712). */
export type TypedRequest = {
  domain: { name: string; version: string; chainId: number; verifyingContract: Address }
  types: typeof REQUEST_TYPES
  primaryType: 'ForwardRequest'
  message: ForwardRequest
}
export const typedRequest = (chainId: number, forwarder: Address, message: ForwardRequest): TypedRequest => ({
  domain: { name: 'LEASH', version: '1', chainId, verifyingContract: forwarder },
  types: REQUEST_TYPES,
  primaryType: 'ForwardRequest',
  message,
})

/** A signer that has its own way to sign requests. For all others, the hash of the request is signed as a message. */
export interface RequestSigner extends Signer {
  signRequest(request: TypedRequest): Promise<Hex>
}

/** What a wallet for an ordinary account can do, such as an account of viem. */
export type Wallet = {
  address: Address
  signMessage: (m: { message: { raw: Hex } }) => Promise<Hex>
  signTypedData: (request: TypedRequest) => Promise<Hex>
}

/** An ordinary wallet as a key. If somebody forges it one day, its node can lose its cap per epoch and no more. */
export function walletKey(wallet: Wallet): RequestSigner {
  return {
    authority: authorityOf(ACCOUNT, hexToBytes(wallet.address)),
    signRequest: (request) => wallet.signTypedData(request),
    prove: async (place, kind, content) => {
      const raw = bytesToHex(place.digest(kind, content))
      return proofOf(hexToBytes(await wallet.signMessage({ message: { raw } })))
    },
  }
}

/** Whether an account signed this digest. For a `Place` that should understand accounts. */
export function checkAccount(address: Uint8Array, digest: Uint8Array, signature: Uint8Array): boolean {
  const v = signature[64]
  if (address.length !== 20 || signature.length !== 65 || (v !== 27 && v !== 28)) return false
  const recovered = Uint8Array.of(v - 27, ...signature.subarray(0, 64))
  try {
    if (secp256k1.Signature.fromBytes(recovered, 'recovered').hasHighS()) return false // there is a second form of each
    const key = secp256k1.recoverPublicKey(recovered, hexToBytes(hashMessage({ raw: digest })), { prehash: false })
    const point = secp256k1.Point.fromBytes(key).toBytes(false)
    return keccak256(point.subarray(1)).slice(26) === bytesToHex(address).slice(2)
  } catch {
    return false // such a signature belongs to no key at all
  }
}

/** Several keys, of which at least `need` have to sign. A member that does not take part is given as its authority. */
export class Group implements Signer {
  readonly need: number
  readonly members: readonly (Signer | Uint8Array)[]
  readonly authority: Bytes
  readonly #several: Several

  constructor(need: number, members: readonly (Signer | Uint8Array)[]) {
    this.need = need
    this.members = members
    this.#several = new Several(need, members)
    this.authority = this.#several.authority
  }

  prove(place: Place, kind: number, content: Data): Promise<Bytes> {
    return this.#several.prove(place, kind, content)
  }
}

/** What the chain checks for a request: the signature of a key, or those of the first members of a group that sign. */
export async function signRequest(signers: Address, key: Signer, request: TypedRequest): Promise<Hex> {
  if (key instanceof Group) {
    const signing = key.members.filter((m): m is Signer => !(m instanceof Uint8Array)).slice(0, key.need)
    if (signing.length < key.need) throw new Error(`this group needs ${key.need} signatures`)
    const parts = await Promise.all(
      signing.map(async (m) => ({ account: accountOf(signers, m.authority), signature: await signRequest(signers, m, request) })),
    )
    // In this order, the chain sees at once that nobody is there twice.
    parts.sort((a, b) => (keccak256(a.account) < keccak256(b.account) ? -1 : 1))
    return encodeAbiParameters(
      [{ type: 'bytes[]' }, { type: 'bytes[]' }],
      [parts.map((p) => p.account), parts.map((p) => p.signature)],
    )
  }
  if ('signRequest' in key) return (key as RequestSigner).signRequest(request)
  const proof = await key.prove(requests, Kind.MESSAGE, hexToBytes(hashTypedData(request)))
  // A proof begins with 0 if it is a signature of the key itself. The chain cannot check grants, or lists under one signature.
  if (proof[0] !== 0) throw new Error('the chain needs a signature of the key itself')
  return bytesToHex(proof.subarray(1))
}

type Parsed = { algorithm: number; publicKey: Uint8Array } | { need: number; members: Uint8Array[] }

/** An authority of Hapteron that the chain has an account for: a key, or some of several. */
function parse(a: Uint8Array): Parsed {
  const view = new DataView(a.buffer, a.byteOffset, a.byteLength)
  if (a[0] === 1 && a.length > 5) return { algorithm: view.getInt32(1), publicKey: a.subarray(5) }
  if (a[0] === 3 && a.length > 3) {
    const members: Uint8Array[] = []
    let at = 3
    for (let i = 0; i < a[2]!; i++) {
      const end = at + 3 > a.length ? Infinity : at + 3 + (view.getUint32(at - 1) & 0xffffff)
      if (end > a.length) throw new Error('this authority cannot be read')
      members.push(a.subarray(at + 3, end))
      at = end
    }
    if (at === a.length) return { need: a[1]!, members }
  }
  throw new Error('the chain has no account for this authority')
}

/** The members of a group, and how many of them have to sign. The result is undefined if this is a single key. */
export function membersOf(authority: Uint8Array): { need: number; members: Uint8Array[] } | undefined {
  const parsed = parse(authority)
  return 'need' in parsed ? parsed : undefined
}

const LENGTHS = new Map<number, number>([
  [Algorithm.ML_DSA_65, 1952],
  [Algorithm.SLH_DSA_SHA2_128S, 32],
])

/**
 * The account on the chain that stands for an authority. It is computed here, so nobody has to be trusted for it. For a
 * post-quantum key or a group it is a small contract that `signers` creates, for a wallet it is the wallet.
 */
export function accountOf(signers: Address, authority: Uint8Array): Address {
  const a = parse(authority)
  if ('members' in a) {
    const args = encodeAbiParameters(GROUP, [a.members.map((m) => accountOf(signers, m)), BigInt(a.need)])
    return getCreate2Address({ from: signers, salt: zeroHash, bytecode: concat([signerGroupCode, args]) })
  }
  if (a.algorithm === ACCOUNT && a.publicKey.length === 20) return getAddress(bytesToHex(a.publicKey))
  if (LENGTHS.get(a.algorithm) !== a.publicKey.length) throw new Error('the chain cannot check signatures of this algorithm')
  // The code of OpenZeppelin's `Clones` with the key behind it. The first contract that `signers` created is what it runs.
  const bytecode = concat([
    '0x61',
    numberToHex(a.publicKey.length + 0x2d, { size: 2 }),
    '0x3d81600a3d39f3363d3d373d3d3d363d73',
    getCreateAddress({ from: signers, nonce: 1n }),
    '0x5af43d82803e903d91602b57fd5bf3',
    bytesToHex(a.publicKey),
  ])
  return getCreate2Address({ from: signers, salt: zeroHash, bytecode })
}
const GROUP = [{ type: 'bytes[]' }, { type: 'uint64' }] as const

/** Whether nobody can sign for an authority without a key for ML-DSA-65 or SLH-DSA, as the chain sees it. */
export function isPostQuantum(authority: Uint8Array): boolean {
  const a = parse(authority)
  if ('members' in a) return a.members.filter((m) => !isPostQuantum(m)).length < a.need
  return LENGTHS.has(a.algorithm)
}

/** What has to be created on the chain before an authority can be used, the members of a group first. */
export type Creation = { account: Address; postQuantum: boolean } & (
  { functionName: 'create'; args: readonly [Hex] } | { functionName: 'createGroup'; args: readonly [Hex[], bigint] }
)
export function creationsOf(signers: Address, authority: Uint8Array): Creation[] {
  const a = parse(authority)
  const made = { account: accountOf(signers, authority), postQuantum: isPostQuantum(authority) }
  if ('members' in a) {
    const members = a.members.map((m) => accountOf(signers, m))
    return [
      ...a.members.flatMap((m) => creationsOf(signers, m)),
      { ...made, functionName: 'createGroup', args: [members, BigInt(a.need)] },
    ]
  }
  return a.algorithm === ACCOUNT ? [] : [{ ...made, functionName: 'create', args: [bytesToHex(a.publicKey)] }]
}

/** 32 random bytes: a seed, a secret that stops a node, an emergency secret. Use each of them for one thing only. */
export const newSecret = (): Hex => bytesToHex(crypto.getRandomValues(new Uint8Array(32)))

/**
 * What goes on chain instead of a secret: its hash, together with what the secret is for. So nobody can copy a hash and get
 * somebody to show the secret for something else.
 */
const hashFor = (purpose: string, secret: Hex, ...place: Hex[]): Hex =>
  keccak256(concat([stringToHex(purpose, { size: 32 }), ...place, secret]))

/** For the secret that stops node 0, and so all payments. */
export const rootStopHashOf = (secret: Hex): Hex => hashFor('stop', secret)
/**
 * For the secret that stops another node. `parent` is the number of the node above it. With another vault or a wrong number, the
 * secret will not work: `isStopSecret` tells whether it does. The id of the chain is the one it had when the vault was made.
 */
export const stopHashOf = ({ chainId, address }: Pick<VaultId, 'chainId' | 'address'>, parent: number, secret: Hex): Hex =>
  hashFor('stop', secret, numberToHex(chainId, { size: 32 }), pad(address), numberToHex(parent, { size: 32 }))
export const emergencyHashOf = (secret: Hex): Hex => hashFor('emergency', secret)
/** For the secret of a one-time payment. */
export const paymentHashOf = (secret: Hex): Hex => hashFor('payment', secret)
