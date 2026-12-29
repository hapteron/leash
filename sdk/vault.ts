import {
  bytesToHex,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  hexToBytes,
  isAddressEqual,
  keccak256,
  pad,
  parseEventLogs,
  size,
  toBytes,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem'
import { factoryAbi, forwarderAbi, leashAbi, signersAbi } from './abi.ts'
import { BLOCKS_AT_ONCE, TURNS, costOfData, found, random, shortly, sleep, transact, type Relayer } from './calls.ts'
import { isOfVault, isRefusal, nameOf, reasonOf } from './errors.ts'
import type { PaymentChecker } from './hash-chains.ts'
import {
  Group,
  accountOf,
  creationsOf,
  membersOf,
  signRequest,
  typedRequest,
  type Creation,
  type ForwardRequest,
  type RequestSigner,
  type Signer,
} from './keys.ts'
import {
  Draft,
  authoritiesOf,
  dataOf,
  forwarderOf,
  isKnown,
  isNested,
  partsOf,
  signersOf,
  type SignedRequest,
  type PreparedRequest,
  type VaultId,
} from './request.ts'
import { readTree, type Tree } from './tree.ts'
import { upToDate } from './up-to-date.ts'

export type Settings = {
  token: Address
  emergencyAddress: Address
  period: number
  /** How many seconds a reservation may last. With 0, nothing can be reserved. */
  maxTerm: number
  maxDepth: number
  pqOnly: boolean
  cap: bigint
  expiry: number
  /** `rootStopHashOf(secret)` */
  stopHash: Hex
  /** `emergencyHashOf(secret)`, with another secret */
  emergencyHash: Hex
}

/**
 * What happened to a draft. One of the three is there:
 * - `receipt`: it was carried out in this transaction. That can be an earlier one, or that of somebody else who was faster.
 * - `refused`: it was not carried out, for this reason, and it will not be. Either the request never left this program, except to
 *   ask a node of the chain, or it can no longer be carried out.
 * - `error`: something else went wrong, such as the connection. If this is an `UnknownOutcome`, the draft may have been carried out,
 *   or may still be. Otherwise nothing was sent.
 */
export type Outcome = { receipt?: TransactionReceipt; refused?: string; error?: unknown }

/** The vault has refused something. The message is what it says, such as "OverCap 3", and `reason` is the first word of it. */
export class RefusedByVault extends Error {
  override readonly name = 'RefusedByVault'
  readonly reason: string
  constructor(message: string) {
    super(message)
    this.reason = message.split(' ')[0]!
  }
}

const asRefusal = (error: unknown): never => {
  throw isRefusal(error) ? new RefusedByVault(reasonOf(error)) : error
}

/**
 * Others may have the request with this draft, and what becomes of it is not certain before its deadline. Give this error to
 * `Vault.resume` to find out. This never pays twice. To replace the request, send something else with the same `nonce`: only one of
 * the two can be carried out.
 */
export class UnknownOutcome extends Error {
  override readonly name = 'UnknownOutcome'
  readonly signed: SignedRequest
  /** Where the draft is in the request, which can contain drafts of others too. */
  readonly position: number
  /** Why the vault would refuse it now, such as "OverCap", if this is known. It may be carried out later all the same. */
  readonly reason: string | undefined
  /**
   * The transaction in which the number of the request was used, if it does not show for what. This happens if a contract has submitted the
   * request, together with others for example. If you have signed only one request with this number, it was carried out there.
   */
  readonly transaction: Hex | undefined

  constructor(
    signed: SignedRequest,
    position: number,
    why: string,
    cause: unknown,
    { refused, transaction }: { refused?: string; transaction?: Hex } = {},
  ) {
    super(`this request ${why}`, { cause })
    this.signed = signed
    this.position = position
    this.reason = refused?.split(' ')[0]
    this.transaction = transaction
  }

  /** What Node prints. Otherwise, this would be the whole interface of the contract, which is part of the errors of viem. */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `${this.stack}\n  because of: ${reasonOf(this.cause)}`
  }
}

/** The receipt of a draft that was carried out. Otherwise, this throws `RefusedByVault`, `UnknownOutcome`, or another error. */
export function receiptOf({ receipt, refused, error }: Outcome): TransactionReceipt {
  if (receipt) return receipt
  throw refused === undefined ? error : new RefusedByVault(refused)
}

export type SignOptions = {
  /**
   * For how many seconds the request may be carried out: 600 if nothing else is said. If it is carried out many hours after it was
   * signed, `submit` may not find it.
   */
  lifetime?: number
  /** The number of the request, if it is not the next one of this account. With the number of an earlier one, it replaces that. */
  nonce?: bigint
  /** How much gas there is for all calls together, and for each draft if there are several. What is not used costs nothing. */
  gas?: bigint
  gasEach?: bigint
}

// What goes in one transaction. Nodes of the network take at most 128 KB.
const MAX_CALLS = 100
const MAX_BYTES = 100_000
/** A draft with more calls than this is sent alone, so that the others do not need as much gas. */
const MANY_CALLS = 10
/** How many blocks a node may be behind another one. */
const BLOCKS_BEHIND = 50n
/** In how many blocks to look at most. The block in `since` is not signed, so a stranger can write anything there. */
const MOST_BLOCKS = 10_000n
/** How often to try a request that was refused for no reason, and how often to sign again if its number was used in the meantime. */
const ATTEMPTS = 5

/**
 * How much gas a draft may use. A payment 32 levels below the owner takes at most 350,000, and more calls much less each. This is
 * far more, because a draft that finds too little is skipped, and the price of storage on the chain may rise.
 */
const gasFor = (calls: number) => 2_000_000n + 200_000n * BigInt(calls)
const atMost = (gas: bigint) => min(gas, 13_500_000n)

/**
 * One vault, reached through a node of the chain. The relayer only pays for gas: it has no rights over the vault, unless its own
 * account owns a node, and anyone else could send the same requests.
 */
export class Vault implements VaultId {
  readonly address: Address
  readonly factory: Address
  readonly chainId: number
  /** The answers of this reader are never older than the last transaction whose receipt it has seen. See `upToDate`. */
  readonly reader: PublicClient
  readonly #relayer: Relayer | undefined

  /** Without a relayer, it can read, sign, and find out what became of requests that others submit. */
  constructor(factory: Address, address: Address, reader: PublicClient, relayer?: Relayer) {
    const chain = relayer?.chain ?? reader.chain
    if (!chain) throw new Error('the reader does not say which chain this is')
    if (reader.chain && reader.chain.id !== chain.id) throw new Error('the reader and the relayer are on different chains')
    this.factory = factory
    this.address = address
    this.chainId = chain.id
    this.reader = upToDate(reader)
    this.#relayer = relayer
  }

  get relayer(): Relayer {
    if (!this.#relayer) throw new Error('this vault has no relayer, which would send transactions and pay for gas')
    return this.#relayer
  }

  /**
   * Create a vault for the owner with this authority, or find it if these exact settings were used before. Before any
   * money goes in, let the owner sign an empty draft and give it to `refusal`: it shows that the chain accepts the owner's
   * keys. A vault for a wrong key can never be repaired.
   */
  static async create(
    factory: Address,
    settings: Settings,
    owner: Uint8Array,
    salt: Hex,
    client: PublicClient,
    relayer: Relayer,
  ): Promise<Vault> {
    const reader = upToDate(client)
    await create(factory, [owner], reader, relayer)
    const call = { address: factory, abi: factoryAbi, args: [settings, accountOf(signersOf({ factory }), owner), salt] } as const
    const vault = new Vault(factory, await reader.readContract({ ...call, functionName: 'predict' }), reader, relayer)
    if (!(await vault.isGenuine())) await transact(reader, relayer, { ...call, functionName: 'create' }).catch(asRefusal)
    return vault
  }

  /** Whether the factory created it. A payee should check this before it accepts a reservation as payment. */
  isGenuine(): Promise<boolean> {
    return this.reader.readContract({ address: this.factory, abi: factoryAbi, functionName: 'isVault', args: [this.address] })
  }

  draft(node: number): Draft {
    return new Draft(this, node)
  }

  tree(): Promise<Tree> {
    return readTree(this.reader, this)
  }

  /** How many nodes there are, which is also the number that the next one gets. */
  size(): Promise<number> {
    return this.reader.readContract({ address: this.address, abi: leashAbi, functionName: 'size' })
  }

  /** One node, as the contract stores it. If there is none with this number, or not yet, this throws `RefusedByVault`. */
  async node(id: number) {
    const call = { address: this.address, abi: leashAbi, functionName: 'node', args: [BigInt(id)] } as const
    const node = await this.reader.readContract(call)
    if (isAddressEqual(node.authority, zeroAddress)) throw new RefusedByVault(`NoSuchNode ${id}`)
    return node
  }

  /** The only token that budgets are counted in. */
  token(): Promise<Address> {
    return this.reader.readContract({ address: this.address, abi: leashAbi, functionName: 'token' })
  }

  /** If there is no such reservation, or not yet, its `kind` is 0. Otherwise it is 1 for a one-time payment and 2 for a stream. */
  reservation(id: Hex) {
    return this.reader.readContract({ address: this.address, abi: leashAbi, functionName: 'reservation', args: [id] })
  }

  /** The time of the chain, in seconds. */
  async now(): Promise<number> {
    return Number((await this.reader.getBlock()).timestamp)
  }

  /** The number that the next request of this account has to have, over all vaults of the factory. */
  nonceOf(account: Address, blockNumber?: bigint): Promise<bigint> {
    const at = blockNumber === undefined ? {} : { blockNumber }
    return this.reader.readContract({
      address: forwarderOf(this),
      abi: forwarderAbi,
      functionName: 'nonces',
      args: [account],
      ...at,
    })
  }

  /** Make sure that the account of an authority exists on the chain. This is done once, and for all vaults. Anyone can do it. */
  async createAccount(authority: Uint8Array): Promise<Address> {
    await create(this.factory, [authority], this.reader, this.relayer)
    return accountOf(signersOf(this), authority)
  }

  // ---------------------------------------------------------------- requests

  /**
   * One draft, signed with this key. If the vault refuses it, nothing is sent and nothing is paid, and this throws
   * `RefusedByVault`. After an `UnknownOutcome`, call `resume` and not `send`, which could pay again.
   */
  async send(key: Signer, draft: Draft, options: SignOptions = {}): Promise<TransactionReceipt> {
    const [outcome] = await this.#send(key, [draft], options)
    return receiptOf(outcome!)
  }

  /**
   * What became of a draft after an `UnknownOutcome`. If it was not carried out, this tries it again with the same request, so it
   * never pays twice. It throws the same errors as `send`.
   */
  async resume({ signed, position }: Pick<UnknownOutcome, 'signed' | 'position'>): Promise<TransactionReceipt> {
    if (!partsOf(signed.request.data)[position]) throw new Error('there is no such draft in this request')
    return receiptOf((await this.submit(signed))[position]!)
  }

  /**
   * Many drafts of nodes that belong to this key, in this order. As many as fit go in one transaction, under one signature. A draft
   * that the vault refuses does not stop the others.
   */
  async sendAll(key: Signer, drafts: readonly Draft[], options: Omit<SignOptions, 'nonce'> = {}): Promise<Outcome[]> {
    const outcomes: Outcome[] = []
    const waiting = grouped(drafts)
    for (let group = waiting.shift(); group; group = waiting.shift()) {
      const these = group.map((i) => drafts[i]!)
      const results = await this.#send(key, these, options).catch((error: unknown) => these.map((): Outcome => ({ error })))
      if (these.length > 1 && results.every((r) => r.refused === 'TooLittleGas')) {
        // They are too much for one transaction after all.
        const half = Math.ceil(group.length / 2)
        waiting.unshift(group.slice(0, half), group.slice(half))
      } else group.forEach((i, n) => (outcomes[i] = results[n]!))
    }
    return outcomes
  }

  /**
   * Make sure that a request is not carried out any more, for example after an `UnknownOutcome`. This uses up its number with an empty
   * request, so `key` has to be the same. The answer is the receipt if the draft was carried out before after all, or undefined if it
   * never will be. If this fails, for example because there is no connection, you can repeat it.
   */
  async cancel(
    key: Signer,
    { signed, position }: Pick<UnknownOutcome, 'signed' | 'position'>,
  ): Promise<TransactionReceipt | undefined> {
    const { from, nonce } = signed.request
    if (!isAddressEqual(accountOf(signersOf(this), key.authority), from)) throw new Error('another key has signed this request')
    const isRefused = (e: unknown) => {
      if (!(e instanceof RefusedByVault)) throw e
      return undefined
    }
    await this.send(key, this.draft(0), { nonce }).catch(isRefused) // refused if the number was used already
    return this.resume({ signed, position }).catch(isRefused)
  }

  /**
   * Sign without sending. The requests of one account have numbers and are carried out in this order, so only the next one
   * can be sent. If its call fails, it is not used up, and can be sent again until its deadline.
   */
  async sign(key: Signer, drafts: Draft | readonly Draft[], options: SignOptions = {}): Promise<SignedRequest> {
    const prepared = await this.prepare(key.authority, drafts, options)
    return { ...prepared, signature: await signRequest(signersOf(this), key, typed(this, prepared)) }
  }

  /**
   * The same request without a signature. `refusal` says whether the vault would carry it out. Those who should sign it can do this on other
   * computers, without a connection: see `approve` and `withApprovals`.
   */
  async prepare(authority: Uint8Array, drafts: Draft | readonly Draft[], options: SignOptions = {}): Promise<PreparedRequest> {
    const all: readonly Draft[] = drafts instanceof Draft ? [drafts] : drafts
    if (!all.every((d) => sameVault(d.vault, this))) throw new Error('one signature is for one vault')
    const from = accountOf(signersOf(this), authority)
    const [next, block] = await Promise.all([this.nonceOf(from), this.reader.getBlock()])
    const { nonce = next } = options
    if (nonce < next) throw new RefusedByVault('NonceUsed')
    const gasEach = options.gasEach ?? atMost(gasFor(Math.max(0, ...all.map((d) => d.calls.length))))
    const calls = all.reduce((sum, d) => sum + d.calls.length, 0)
    const gas = options.gas ?? atMost(all.length > 1 ? gasEach + 500_000n * BigInt(calls) + 500_000n : gasEach)
    const request = {
      from,
      to: this.address,
      value: 0n,
      gas: gas + random(20), // so that no two requests are the same. Otherwise, one payment could be taken for two.
      nonce,
      deadline: Number(block.timestamp) + (options.lifetime ?? 600),
      data: dataOf(all, gasEach),
    }
    return { request, authorities: authoritiesOf(all), since: block.number }
  }

  /**
   * Carry out a signed request, whoever signed it, or find out what became of it. The answer has one outcome for each draft in it.
   * This can be repeated: a request is carried out once. If the vault refuses it for now, the outcome is an `UnknownOutcome` until
   * its deadline, because others may have the request too. Ask `refusal` first to see the reason without sending anything.
   */
  async submit(signed: SignedRequest): Promise<Outcome[]> {
    this.#check(signed)
    return this.#submit(signed, true)
  }

  /**
   * What became of a request that somebody else submits, such as a service that pays for the gas. Nothing is sent, and this needs no
   * relayer. The answer is the same as that of `submit`: before the deadline, a request that was not carried out is an `UnknownOutcome`.
   */
  async outcome(signed: SignedRequest): Promise<Outcome[]> {
    this.#check(signed)
    return this.#lookUp(signed, true, ATTEMPTS, new Error('nobody has submitted it yet'))
  }

  /** `shared`: whether others may have the request already. */
  async #submit(signed: SignedRequest, shared: boolean, attempt = 1): Promise<Outcome[]> {
    try {
      await this.#createAccounts(signed)
      return this.#outcomes(await this.#execute(signed, () => (shared = true)), signed)
    } catch (cause) {
      return this.#lookUp(signed, shared, attempt, cause)
    }
  }

  /** What became of a request after this has happened. If nothing is wrong with it, it is submitted again, up to `ATTEMPTS` times. */
  async #lookUp(signed: SignedRequest, shared: boolean, attempt: number, cause: unknown): Promise<Outcome[]> {
    const { request } = signed
    const all = (outcome: Outcome) => partsOf(request.data).map(() => outcome)
    const unknown = (why: string, transaction?: Hex, reasons: readonly (string | undefined)[] = []) =>
      partsOf(request.data).map((_, i): Outcome => {
        const words = `${why}: ${reasons[i] ?? reasonOf(cause)}`
        return { error: new UnknownOutcome(signed, i, words, cause, { transaction, refused: reasons[i] }) }
      })
    try {
      const reasons = await this.#reasons(signed)
      // Ask for the number after the reasons, because the request can be carried out while this looks for them.
      const { number, timestamp } = await this.reader.getBlock()
      if ((await this.nonceOf(request.from, number)) > request.nonce) {
        const use = await this.#useOf(signed, number)
        if (use?.by === 'this') return this.#outcomes(await this.#receipt(use.hash), signed)
        // If nobody else has it, and nothing is found since it was signed, the number was used before.
        if (use?.by === 'another' || (!use && !shared)) return all({ refused: 'NonceUsed' })
        const where = use ? `in transaction ${use.hash}, which does not show for what` : 'in a transaction that was not found'
        return unknown(`may have been carried out, because its number was used ${where}`, use?.hash)
      }
      const wasRefused = isRefusal(cause) || cause instanceof RefusedByVault
      if (reasons.includes(undefined) && (shared || wasRefused) && attempt < ATTEMPTS) {
        // Nothing is wrong with it now. The node that refused it may not have had the last block, or another transaction of the
        // relayer took the place of this one. It is carried out once, however often it is sent.
        await sleep(shortly(this.reader))
        return this.#submit(signed, shared, attempt + 1)
      }
      if (!shared) return reasons.map((refused) => (refused === undefined ? { error: cause } : { refused }))
      if (BigInt(request.deadline) < timestamp) return all({ refused: 'Expired' })
      // Others can send it again, whatever the reason was. Only its deadline ends this.
      return unknown('was not carried out until now, but it may still be until its deadline', undefined, reasons)
    } catch {
      return shared ? unknown('may have been carried out') : all({ error: cause })
    }
  }

  /**
   * What a request would be refused for now, or undefined if it would be carried out. Nothing is sent. This does not say what the
   * request costs the relayer, who also pays for the accounts of new keys: they are in `signed.authorities`.
   */
  async refusal(signed: SignedRequest | PreparedRequest): Promise<string | undefined> {
    this.#check(signed, false)
    const reasons = await this.#reasons(signed)
    return reasons.includes(undefined) ? undefined : reasons[0]
  }

  /** The transaction in which a request was carried out, whoever sent it, as far as this can be told for certain. */
  async find(signed: SignedRequest): Promise<TransactionReceipt | undefined> {
    this.#check(signed)
    const use = await this.#useOf(signed, await this.reader.getBlockNumber({ cacheTime: 0 }))
    return use?.by === 'this' ? this.#receipt(use.hash) : undefined
  }

  /**
   * The account of the relayer makes these calls itself, if the node belongs to it. It costs less than a signed request. If this
   * throws anything else than `RefusedByVault`, the calls may have been made, or may still be. Look at the chain before you repeat it.
   */
  async call(draft: Draft): Promise<TransactionReceipt> {
    if (!sameVault(draft.vault, this)) throw new Error('this draft is for another vault')
    const missing = await this.#missing(draft.data, authoritiesOf([draft]))
    const reason = missing.length && (await this.#reason(draft.data, { account: this.relayer.account.address }, missing))
    if (reason) throw new RefusedByVault(reason)
    await create(this.factory, draft.authorities, this.reader, this.relayer)
    const { functionName, args } = decodeFunctionData({ abi: leashAbi, data: draft.data })
    return this.#call(functionName, args ?? [], true)
  }

  /** The numbers of the nodes that a transaction has added to this vault. */
  addedNodes(receipt: TransactionReceipt): number[] {
    const events = parseEventLogs({ abi: leashAbi, logs: receipt.logs, eventName: 'NodeAdded' })
    return events.filter((e) => isAddressEqual(e.address, this.address)).map((e) => Number(e.args.node))
  }

  // ---------------------------------------------------------------- open to anyone

  recordDeposit(): Promise<TransactionReceipt> {
    return this.#call('recordDeposit', [])
  }

  stopWithSecret(node: number, secret: Hex): Promise<TransactionReceipt> {
    return this.#call('stopWithSecret', [BigInt(node), secret])
  }

  emergencyWithdraw(secret: Hex): Promise<TransactionReceipt> {
    return this.#call('emergencyWithdraw', [secret])
  }

  /** Release reservations that are finished. If there are several, those that cannot be released now are skipped. */
  release(...ids: Hex[]): Promise<TransactionReceipt> {
    const [id, ...others] = ids
    if (id && !others.length) return this.#call('release', [id])
    const calls = ids.map((i) => encodeFunctionData({ abi: leashAbi, functionName: 'release', args: [i] }))
    return this.#call('tryMulticall', [gasFor(1), calls])
  }

  /** Claim everything that was paid in a stream. */
  claim(checker: PaymentChecker): Promise<TransactionReceipt> {
    const args = checker.claim()
    if (!args) throw new Error('nothing was paid yet')
    return this.#call('claim', args)
  }

  // ---------------------------------------------------------------- how

  async #call(functionName: string, args: readonly unknown[], once = false): Promise<TransactionReceipt> {
    const call = { address: this.address, abi: leashAbi, functionName, args }
    return transact(this.reader, this.relayer, call, undefined, once).catch(asRefusal)
  }

  #check(signed: SignedRequest | PreparedRequest, needsSignature = true): void {
    const { request } = signed
    if (needsSignature && !('signature' in signed)) throw new Error('nobody has signed this request yet')
    if (!isAddressEqual(request.to, this.address)) throw new Error('this request is for another vault')
    if (request.value !== 0n) throw new Error('a vault takes no value')
    if (partsOf(request.data).some(isNested)) throw new Error('a list inside of another list')
    if (!isKnown(request.data)) throw new Error('this request makes a call that this program does not know')
  }

  async #send(key: Signer, drafts: readonly Draft[], options: SignOptions): Promise<Outcome[]> {
    for (let attempt = 1; ; attempt++) {
      const outcomes = await this.#submit(await this.sign(key, drafts, options), false)
      const again = outcomes.every((o) => o.refused === 'NonceUsed') && options.nonce === undefined && attempt < TURNS
      if (!again) return outcomes
      // This request can never be carried out, because another program with this key has used its number. Take the next one, but
      // not at the same moment as the others.
      await sleep(Number(random(10)))
    }
  }

  #receipt(hash: Hex): Promise<TransactionReceipt> {
    return found(this.reader, () => this.reader.getTransactionReceipt({ hash }))
  }

  #execute({ request: { nonce: _, ...request }, signature }: SignedRequest, onSend: () => void): Promise<TransactionReceipt> {
    const call = { address: forwarderOf(this), abi: forwarderAbi, functionName: 'execute', args: [{ ...request, signature }] }
    return transact(this.reader, this.relayer, call, onSend)
  }

  /** What has to be created first. The list of authorities is not signed, so only those count that the calls really name. */
  async #missing(data: Hex, authorities: readonly Hex[]): Promise<Creation[]> {
    const signers = signersOf(this)
    const named = authorities
      .map((a) => hexToBytes(a))
      .filter((a) => data.toLowerCase().includes(accountOf(signers, a).slice(2).toLowerCase()))
    return missing(signers, named, this.reader)
  }

  /** What the vault refuses should cost nothing, so this asks before it pays for accounts. */
  async #createAccounts(signed: SignedRequest): Promise<void> {
    const creations = await this.#missing(signed.request.data, signed.authorities)
    const reason = creations.length ? await this.refusal(signed) : undefined
    if (reason !== undefined) throw new RefusedByVault(reason)
    await createAll(this.factory, creations, this.reader, this.relayer)
  }

  /** Why each part of a request would be refused now, and undefined for a part that would be carried out. */
  async #reasons(signed: SignedRequest | PreparedRequest, attempt = 1): Promise<(string | undefined)[]> {
    const { nonce, ...request } = signed.request
    const signature = 'signature' in signed ? signed.signature : undefined
    const parts = partsOf(request.data)
    const all = (reason: string) => parts.map(() => reason)
    const isGood = async (signature: Hex) => {
      const args = [{ ...request, signature }] as const
      return this.reader.readContract({ address: forwarderOf(this), abi: forwarderAbi, functionName: 'verify', args })
    }
    if (signature === undefined || !(await isGood(signature))) {
      const { number, timestamp } = await this.reader.getBlock()
      const next = await this.nonceOf(request.from, number)
      if (nonce !== next) return all(nonce < next ? 'NonceUsed' : 'NonceTooHigh')
      if (BigInt(request.deadline) < timestamp) return all('Expired')
      if (signature !== undefined) {
        // Signatures of wallets have 65 bytes. All others are checked by the contract that stands for the key.
        const exists = size(signature) === 65 || (await this.reader.getCode({ address: request.from }))
        return all(exists ? 'BadSignature' : 'NoSuchSigner')
      }
    }
    // The forwarder does not say why a call failed, so each part is tried without it.
    const from = { account: forwarderOf(this), dataSuffix: request.from }
    const creations = await this.#missing(request.data, signed.authorities)
    const reasons = await Promise.all(parts.map((data) => this.#reason(data, from, creations)))
    if (!reasons.includes(undefined)) return reasons
    // The others would be carried out, but maybe not with the gas of the request.
    const together = await this.#reason(request.data, from, creations, request.gas + costOfData(request.data))
    if (together === undefined) return reasons
    // If the vault gives another reason, something has changed since the first question.
    if (!isOfVault(together) || together === 'TooLittleGas') return all('TooLittleGas')
    return attempt < ATTEMPTS ? this.#reasons(signed, attempt + 1) : all(together)
  }

  /** Why the vault would refuse a call, or undefined. The accounts in `creations` count as created. */
  async #reason(
    data: Hex,
    from: { account: Address; dataSuffix?: Hex },
    creations: readonly Creation[],
    gas?: bigint,
  ): Promise<string | undefined> {
    const { functionName, args } = decodeFunctionData({ abi: leashAbi, data })
    const stateDiff = creations.filter((c) => c.postQuantum).map(({ account }) => ({ slot: slotOf(account), value: pad('0x1') }))
    const stateOverride = stateDiff.length ? [{ address: signersOf(this), stateDiff }] : undefined
    try {
      await this.reader.simulateContract({
        address: this.address,
        abi: leashAbi,
        functionName,
        args,
        ...from,
        gas,
        stateOverride,
      } as never)
      return undefined
    } catch (e) {
      if (isRefusal(e) || (gas !== undefined && /out of gas|gas too low/i.test(reasonOf(e)))) return reasonOf(e)
      throw e
    }
  }

  /**
   * Where the number of a request was used, and whether it was by this request, as far as the chain shows it. The request is
   * recognised by its content, because others can write some signatures in another way that is valid too.
   */
  async #useOf(
    { request, since }: SignedRequest,
    latest: bigint,
  ): Promise<{ hash: Hex; by: 'this' | 'another' | 'unclear' } | undefined> {
    const forwarder = forwarderOf(this)
    const what = {
      address: forwarder,
      abi: forwarderAbi,
      eventName: 'ExecutedForwardRequest',
      args: { signer: request.from },
    } as const
    const first = since > BLOCKS_BEHIND ? since - BLOCKS_BEHIND : 0n
    const end = min(first + MOST_BLOCKS, latest)
    for (let fromBlock = first; fromBlock <= end; fromBlock += BLOCKS_AT_ONCE) {
      const events = await this.reader.getContractEvents({
        ...what,
        fromBlock,
        toBlock: min(fromBlock + BLOCKS_AT_ONCE - 1n, end),
      })
      const hash = events.find((e) => e.args.nonce === request.nonce)?.transactionHash
      if (!hash) continue
      const { to, input } = await found(this.reader, () => this.reader.getTransaction({ hash }))
      // Anybody can carry out a request from inside of other calls. Only a transaction with a single request shows for certain which
      // one it was: it calls the forwarder itself, and no other request of the same account was carried out in it.
      const alone = events.filter((e) => e.transactionHash === hash).length === 1
      const call =
        to && isAddressEqual(to, forwarder) && alone ? decodeFunctionData({ abi: forwarderAbi, data: input }) : undefined
      if (call?.functionName !== 'execute' || !isAddressEqual(call.args[0].from, request.from)) return { hash, by: 'unclear' }
      return { hash, by: sameContent(call.args[0], request) ? 'this' : 'another' }
    }
    return undefined
  }

  /** What happened to each part in a transaction with only this request. Those that were skipped have left an event each. */
  #outcomes(receipt: TransactionReceipt, { request }: SignedRequest): Outcome[] {
    const parts = partsOf(request.data)
    if (parts.length === 1) return [{ receipt }]
    const events = parseEventLogs({ abi: leashAbi, logs: receipt.logs, eventName: 'Skipped' }).filter((e) =>
      isAddressEqual(e.address, this.address),
    )
    const skipped = new Map(events.map(({ args }) => [Number(args.index), nameOf(args.err)]))
    return parts.map((_, i) => {
      const refused = skipped.get(i)
      return refused === undefined ? { receipt } : { refused }
    })
  }
}

const typed = (vault: VaultId, { request }: PreparedRequest) => typedRequest(vault.chainId, forwarderOf(vault), request)

/** The signature of one key under a request of `Vault.prepare`. */
export type Approval = { authority: Hex; signature: Hex }

/** Sign a prepared request. This needs no connection. Look at what `explain` says about it before. */
export async function approve(vault: VaultId, key: Signer, prepared: PreparedRequest): Promise<Approval> {
  const signature = await signRequest(signersOf(vault), key, typed(vault, prepared))
  return { authority: bytesToHex(key.authority), signature }
}

/** A prepared request with the signatures of enough keys. `authority` is that of the node: a key, or a `Group` of several. */
export async function withApprovals(
  vault: VaultId,
  authority: Uint8Array,
  prepared: PreparedRequest,
  approvals: readonly Approval[],
): Promise<SignedRequest> {
  /** Answers with a signature that is there already. */
  const standIn = (a: Uint8Array): Signer | undefined => {
    const own = approvals.find((x) => x.authority === bytesToHex(a))
    return own && ({ authority: a, signRequest: async () => own.signature } as unknown as RequestSigner)
  }
  const group = membersOf(authority)
  const key = group
    ? new Group(
        group.need,
        group.members.map((m) => standIn(m) ?? m),
      )
    : standIn(authority)
  if (!key) throw new Error('the key of this node has not signed the request')
  return { ...prepared, signature: await signRequest(signersOf(vault), key, typed(vault, prepared)) }
}

const min = (a: bigint, b: bigint): bigint => (a < b ? a : b)

const sameVault = (a: VaultId, b: VaultId): boolean =>
  a.chainId === b.chainId && isAddressEqual(a.factory, b.factory) && isAddressEqual(a.address, b.address)

/** Whether two requests with the same signer and number are the same. */
type Content = Pick<ForwardRequest, 'to' | 'value' | 'gas' | 'deadline' | 'data'>
const sameContent = (a: Content, b: Content): boolean =>
  isAddressEqual(a.to, b.to) &&
  a.value === b.value &&
  a.gas === b.gas &&
  a.deadline === b.deadline &&
  a.data.toLowerCase() === b.data.toLowerCase()

/** Drafts in groups that should fit into a transaction each. The numbers are their positions. */
function grouped(drafts: readonly Draft[]): number[][] {
  const groups: number[][] = []
  let [calls, bytes] = [Infinity, 0]
  for (const [i, d] of drafts.entries()) {
    const [newCalls, newBytes] = [Math.max(1, d.calls.length), d.data.length / 2 + 100]
    if (newCalls > MANY_CALLS || calls + newCalls > MAX_CALLS || bytes + newBytes > MAX_BYTES) {
      groups.push([])
      ;[calls, bytes] = [0, 0]
    }
    groups.at(-1)!.push(i)
    calls += newCalls > MANY_CALLS ? Infinity : newCalls // nothing goes together with a large one
    bytes += newBytes
  }
  return groups
}

// ---------------------------------------------------------------- accounts of keys

/** Which accounts of these authorities do not exist yet, the members of a group first. */
async function missing(signers: Address, authorities: readonly Uint8Array[], reader: PublicClient): Promise<Creation[]> {
  const creations = new Map(authorities.flatMap((a) => creationsOf(signers, a)).map((c) => [c.account, c] as const))
  const checked = [...creations.values()].map(async (c) => {
    const [code, postQuantum] = await Promise.all([
      reader.getCode({ address: c.account }),
      reader.readContract({ address: signers, abi: signersAbi, functionName: 'isPostQuantum', args: [c.account] }),
    ])
    // A group that was created before some of its members has to be looked at again.
    return code === undefined || postQuantum !== c.postQuantum ? c : []
  })
  return (await Promise.all(checked)).flat()
}

async function createAll(
  factory: Address,
  creations: readonly Creation[],
  reader: PublicClient,
  relayer: Relayer,
): Promise<void> {
  for (const { functionName, args } of creations) {
    await transact(reader, relayer, { address: signersOf({ factory }), abi: signersAbi, functionName, args })
  }
}

async function create(
  factory: Address,
  authorities: readonly Uint8Array[],
  reader: PublicClient,
  relayer: Relayer,
): Promise<void> {
  await createAll(factory, await missing(signersOf({ factory }), authorities, reader), reader, relayer)
}

/** Where `Signers` stores that an account is post-quantum. It is the first thing in its storage. */
const slotOf = (account: Address): Hex =>
  keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [account, 0n]))
