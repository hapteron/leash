import {
  bytesToHex,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  getCreateAddress,
  hexToBytes,
  isAddressEqual,
  keccak256,
  maxUint112,
  type Address,
  type Hex,
} from 'viem'
import { leashAbi } from './abi.ts'
import { HashChains } from './hash-chains.ts'
import { ACCOUNT, Place, accountOf, checkAccount, isPostQuantum, newSecret, paymentHashOf, type ForwardRequest } from './keys.ts'

/** Which vault. The factory that made it is also where its other contracts come from. */
export type VaultId = { chainId: number; factory: Address; address: Address }

/** The two contracts that the factory created first. Their addresses follow from its own. */
export const signersOf = ({ factory }: Pick<VaultId, 'factory'>): Address => getCreateAddress({ from: factory, nonce: 1n })
export const forwarderOf = ({ factory }: Pick<VaultId, 'factory'>): Address => getCreateAddress({ from: factory, nonce: 2n })

/** A request with its signature. Anyone may send it, and it is all that they need. `requestToJson` makes a text of it. */
export type SignedRequest = {
  request: ForwardRequest
  signature: Hex
  /** The authorities that its calls name. Their accounts have to exist before it is sent. */
  authorities: Hex[]
  /** The last block when it was signed. It cannot have been carried out before. */
  since: bigint
}

/** To store a request before it is sent, or to give it to somebody else. */
export const requestToJson = (signed: SignedRequest): string =>
  JSON.stringify(signed, (_, value) => (typeof value === 'bigint' ? `${value}n` : value))

export const requestFromJson = (json: string): SignedRequest =>
  JSON.parse(json, (_, value) => (typeof value === 'string' && /^\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value))

const places = new Map<string, Place>()

/** Where the streams between a buyer and a seller of this vault count. It understands ordinary accounts too. */
export function placeFor({ chainId, address }: VaultId): Place {
  const domain = `leash:eip155:${chainId}:${address.toLowerCase()}`
  const place = places.get(domain) ?? new Place(domain).withSignature(ACCOUNT, checkAccount)
  places.set(domain, place)
  return place
}

/** The id of the reservation that a node makes with this salt. Known before anything is sent. */
export function reservationId({ chainId, address }: VaultId, node: number, salt: Hex): Hex {
  const types = [{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes32' }] as const
  return keccak256(encodeAbiParameters(types, [BigInt(chainId), address, BigInt(node), salt]))
}

/** `expiry` is a time in seconds, at most in the year 2106. */
export type Limits = { cap: bigint; floor: bigint; expiry: number }

/** The vault takes this amount for all free money. */
const ALL = maxUint112

export type OneTimePayment = { id: Hex; secret: Hex; payee: Address; amount: bigint; expiry: number }

/**
 * A list of calls that one node makes. All of them happen or none.
 *
 *     const draft = vault.draft(3).pay(shop, 2_000_000n)
 *     await vault.send(key, draft)
 */
export class Draft {
  readonly vault: VaultId
  readonly node: number
  readonly calls: Hex[] = []
  /** The authorities that the calls name. */
  readonly authorities: Uint8Array[] = []

  constructor(vault: VaultId, node: number) {
    this.vault = vault
    this.node = node
  }

  pay(payee: Address, amount: bigint): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'pay', args: [this.node, payee, amount] }))
  }

  /** Reserve money for one x402 payment. Keep the result: the shop collects the money with its secret. */
  reserveOneTimePayment(payee: Address, amount: bigint, expiry: number): OneTimePayment {
    const salt = newSecret()
    const payment = { id: reservationId(this.vault, this.node, salt), secret: newSecret(), payee, amount, expiry }
    const args = [this.node, salt, payee, amount, expiry, paymentHashOf(payment.secret)] as const
    this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'reserveOneTimePayment', args }))
    return payment
  }

  /** Reserve money for a stream of `chainLength * 2^treeHeight` units. Keep the result: all payments are made from it. */
  reserveStream(s: {
    payee: Address
    price: bigint
    expiry: number
    chainLength: number
    treeHeight: number
    seed?: Hex
  }): HashChains {
    const salt = newSecret()
    const chains = new HashChains(reservationId(this.vault, this.node, salt), s.seed ?? newSecret(), s.chainLength, s.treeHeight)
    const args = [this.node, salt, s.payee, s.price, s.expiry, s.chainLength, s.treeHeight, chains.root] as const
    this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'reserveStream', args }))
    return chains
  }

  /**
   * A new node for this authority, or for an account that exists already. Several nodes may have the same one, and then one
   * signature can serve all of them.
   *
   * `stopHash` is `stopHashOf(vault, parent, secret)`.
   *
   * `next` is the number that the new node has to get, which is `Vault.size`. Say it if other calls name the new node:
   * if somebody else added a node in the meantime, the calls are refused instead of changing the wrong one.
   */
  addNode(parent: number, limits: Limits, authority: Uint8Array | Address, stopHash: Hex, next = 0): this {
    const args = [this.node, parent, next, limits.cap, limits.floor, limits.expiry, this.#account(authority), stopHash] as const
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'addNode', args }))
  }

  setLimits(node: number, { cap, floor, expiry }: Limits): this {
    return this.#add(
      encodeFunctionData({ abi: leashAbi, functionName: 'setLimits', args: [this.node, node, cap, floor, expiry] }),
    )
  }

  setAuthority(node: number, authority: Uint8Array | Address): this {
    const args = [this.node, node, this.#account(authority)] as const
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'setAuthority', args }))
  }

  /** `stopHash` is `stopHashOf(vault, parent, secret)`, where `parent` is the node above `node`, or `rootStopHashOf(secret)` for node 0. */
  setStopHash(node: number, stopHash: Hex): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'setStopHash', args: [this.node, node, stopHash] }))
  }

  restrictPayees(node: number, on: boolean): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'restrictPayees', args: [this.node, node, on] }))
  }

  allowPayee(node: number, payee: Address, ok = true): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'allowPayee', args: [this.node, node, payee, ok] }))
  }

  stopNode(node: number): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'stopNode', args: [this.node, node] }))
  }

  /** Only for node 0. The vault refuses it if less is free at that moment, for example because a node has just paid. */
  withdraw(to: Address, amount: bigint): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'withdraw', args: [to, amount] }))
  }

  /**
   * Only for node 0. Withdraws all free money, however much that is at that moment. What a node has reserved shortly before is not free.
   * So stop the nodes in the same draft, and look at the amount in the event `Withdrawn`.
   */
  withdrawAll(to: Address): this {
    return this.withdraw(to, ALL)
  }

  /** Only for node 0. For tokens of another kind that somebody sent to the vault. */
  withdrawOtherToken(token: Address, to: Address, amount: bigint): this {
    return this.#add(encodeFunctionData({ abi: leashAbi, functionName: 'withdrawOtherToken', args: [token, to, amount] }))
  }

  /** All calls as one. */
  get data(): Hex {
    const [first, ...others] = this.calls
    if (first && !others.length) return first
    return encodeFunctionData({ abi: leashAbi, functionName: 'multicall', args: [this.calls] })
  }

  #account(authority: Uint8Array | Address): Address {
    if (typeof authority === 'string') return authority
    this.authorities.push(authority)
    return accountOf(signersOf(this.vault), authority)
  }

  #add(call: Hex): this {
    this.calls.push(call)
    return this
  }
}

/** Several drafts as one call. Each is carried out or skipped on its own, and each may use this much gas. */
export function dataOf(drafts: readonly Draft[], gasEach: bigint): Hex {
  const [first, ...others] = drafts
  if (first && !others.length) return first.data
  return encodeFunctionData({ abi: leashAbi, functionName: 'tryMulticall', args: [gasEach, drafts.map((d) => d.data)] })
}

/** The parts of a request that are carried out or skipped on their own: one for each draft. */
export function partsOf(data: Hex): readonly Hex[] {
  const call = decode(data)
  return call?.functionName === 'tryMulticall' ? call.args[1] : [data]
}

/** Whether a part has parts of its own. Then the events do not show which of them were skipped. */
export function isNested(part: Hex): boolean {
  const call = decode(part)
  return call?.functionName === 'tryMulticall' || (call?.functionName === 'multicall' && call.args[0].some(isNested))
}

function decode(data: Hex) {
  try {
    return decodeFunctionData({ abi: leashAbi, data })
  } catch {
    return undefined
  }
}

export const authoritiesOf = (drafts: readonly Draft[]): Hex[] => [
  ...new Set(drafts.flatMap((d) => d.authorities.map((a) => bytesToHex(a)))),
]

/**
 * Describe in words what a request does, one line for each call. Show this to a person before they sign. Calls name accounts by
 * their addresses. With the authorities of the draft, the words also say what kind of key is behind an address.
 */
export function explain(
  vault: VaultId,
  { to, data }: Pick<ForwardRequest, 'to' | 'data'>,
  money: { symbol: string; decimals: number },
  authorities: readonly Hex[] = [],
): string[] {
  if (!isAddressEqual(to, vault.address)) return [`call another contract, ${to}, with ${data}`]
  const linesOf = (part: Hex) => explain(vault, { to, data: part }, money, authorities)
  const amount = (x: bigint) => `${formatUnits(x, money.decimals)} ${money.symbol}`
  const time = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  const limits = (cap: bigint, floor: bigint, expiry: number) =>
    `at most ${amount(cap)} and at least ${amount(floor)} per epoch, until ${time(expiry)}`
  const who = (account: Address) => {
    const known = authorities.map((a) => hexToBytes(a)).find((a) => isAddressEqual(accountOf(signersOf(vault), a), account))
    return known ? `a ${isPostQuantum(known) ? 'post-quantum' : 'classical'} key (${account})` : `the account ${account}`
  }
  const call = decode(data)
  switch (call?.functionName) {
    case 'multicall':
      return call.args[0].length ? call.args[0].flatMap(linesOf) : ['nothing, but the number of this request is used up']
    case 'tryMulticall':
      return [
        'each of the following on its own, so that some may be skipped:',
        ...call.args[1].map((part) => linesOf(part).join(', and ')),
      ]
    case 'pay':
      return [`node ${call.args[0]} pays ${amount(call.args[2])} to ${call.args[1]}`]
    case 'reserveOneTimePayment':
      return [`node ${call.args[0]} reserves ${amount(call.args[3])} for ${call.args[2]} until ${time(call.args[4])}`]
    case 'reserveStream': {
      const [node, , payee, price, expiry, chainLength, treeHeight] = call.args
      const units = BigInt(chainLength) << BigInt(treeHeight)
      return [
        `node ${node} reserves ${amount(units * price)} for ${payee}: ${units} units at ${amount(price)}, until ${time(expiry)}`,
      ]
    }
    case 'addNode': {
      const [, parent, next, cap, floor, expiry, account, stopHash] = call.args
      const number = next ? ` with the number ${next}` : ''
      const stop = `the secret that stops it has the hash ${stopHash}`
      return [`add a node${number} under node ${parent} for ${who(account)}: ${limits(cap, floor, expiry)}; ${stop}`]
    }
    case 'setLimits':
      return [`set the limits of node ${call.args[1]}: ${limits(call.args[2], call.args[3], call.args[4])}`]
    case 'setAuthority':
      return [`give node ${call.args[1]} to ${who(call.args[2])}`]
    case 'setStopHash':
      return [`stop node ${call.args[1]} from now on only with the secret that has the hash ${call.args[2]}`]
    case 'restrictPayees':
      return [call.args[2] ? `let node ${call.args[1]} pay only the payees on its list` : `let node ${call.args[1]} pay anyone`]
    case 'allowPayee':
      return [
        `${call.args[3] ? 'add' : 'remove'} payee ${call.args[2]} ${call.args[3] ? 'to' : 'from'} the list of node ${call.args[1]}`,
      ]
    case 'stopNode':
      return [`stop node ${call.args[1]} and everything below it, permanently`]
    case 'withdraw':
      return [`withdraw ${call.args[1] === ALL ? 'all free money' : amount(call.args[1])} to ${call.args[0]}`]
    case 'withdrawOtherToken':
      return [`send ${call.args[2]} units of another token, ${call.args[0]}, to ${call.args[1]}`]
    default:
      return [
        call
          ? `call ${call.functionName}(${(call.args ?? []).join(', ')})`
          : `something that this program does not know: ${data}`,
      ]
  }
}
