import { Answer, EventKind, Invitation, Reader, Source, type Data } from 'hapteron'
import { bytesToHex, hexToBytes, isAddressEqual, size, type Address, type Hex, type TransactionReceipt } from 'viem'
import { PaymentChecker, positionOf, type HashChains, type HashPayment } from './hash-chains.ts'
import { Algorithm, accountOf, type Signer } from './keys.ts'
import { placeFor, signersOf, type VaultId } from './request.ts'
import type { Vault } from './vault.ts'

/**
 * A buyer and a seller, neither of whom trusts the other or the connection. The connection has to keep the order of messages.
 *
 * Each side sends one stream of Hapteron, encrypted for the other side. Each signs twice at the beginning, for an invitation
 * and for its stream: 22 KB in all. After that, the buyer signs nothing, and the seller signs a receipt after every 1,000
 * deliveries. A message of the buyer is 41 bytes longer than its content, a delivery 44.
 *
 * Payments and deliveries alternate: each side continues only when the other has done its part, so whoever stops early gains
 * at most `window` units. A larger window hides more network delay and puts more at risk.
 *
 *     buyer                               seller
 *     request = await buyer.request()  →  session = await seller.accept(vault, request)
 *     opening = await buyer.begin(…)   ←  session.reply
 *                                      →  session.begin(opening)
 *     buyer.pay(), buyer.send(…)       →  session.receive(frame)
 *     buyer.receive(frame)             ←  await session.deliver(…), await session.receipt()
 *
 * Whatever is wrong throws an error. Then this connection cannot be used any more, but the reservation can: both sides can
 * begin again.
 */
export type SessionRequest = { reservation: Hex; invitation: Uint8Array }
export type SessionReply = { opening: Uint8Array; invitation: Uint8Array }
export type Delivery = { units: number; message: Uint8Array; position: bigint }

/** Both a classical and a post-quantum key agreement, so that breaking one of them is not enough. */
const OFFERS = [{ seal: Algorithm.AES_256_GCM, agreement: Algorithm.X_WING }]
const REQUEST_LASTS = 10 * 60_000
const DAY = 86_400_000
const [DATA, PAYMENT] = [0, 1]

const cat = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts))
const u32 = (n: number): Uint8Array => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n)
const readU32 = (b: Uint8Array): number => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0)
const same = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0
const inFuture = (ms: number): Date => new Date(Date.now() + ms)

export type BuyerOptions = {
  /** How many units to pay ahead: 1 if nothing else is said. */
  window?: number
  /** Of how many receipts to keep what is needed to prove deliveries to others: 1 if nothing else is said. */
  receipts?: number
  /** After a restart: `received` of the buyer that used these chains before. */
  received?: number
  /**
   * How many units may get lost in all: ten windows if nothing else is said. When a connection breaks, what was on its way counts as
   * delivered. The seller could also only say so, and break the connection again and again.
   */
  maxLost?: number
  /** After a restart: `lost` of the buyer that used these chains before. */
  lost?: number
}

/** The buyer's side of one stream: the agent whose money was reserved. */
export class Buyer {
  readonly chains: HashChains
  readonly window: number
  readonly maxLost: number
  readonly #vault: VaultId
  readonly #key: Signer
  readonly #seller: Uint8Array
  readonly #receipts: number
  #received: number
  #paid: number
  #lost: number
  /** The seller may not have the last payment, or not its path. */
  #resend = true
  #invitation: Invitation | undefined
  #in: Reader | undefined
  #out: Source | undefined

  /** `key` is that of the node that reserved the money, `seller` the authority that has to answer. */
  constructor(vault: VaultId, key: Signer, seller: Uint8Array, chains: HashChains, options: BuyerOptions = {}) {
    const { window = 1, receipts = 1, received, maxLost = 10 * window, lost = 0 } = options
    this.#vault = vault
    this.#key = key
    this.#seller = seller
    this.chains = chains
    this.window = window
    this.maxLost = maxLost
    this.#lost = lost
    this.#receipts = receipts
    this.#received = received ?? 0
    this.#paid = received === undefined ? 0 : Math.min(received + window, chains.units) // it cannot have been more
  }

  get paid(): number {
    return this.#paid
  }

  get received(): number {
    return this.#received
  }

  /** How many units the seller says that it has sent, although they never arrived. */
  get lost(): number {
    return this.#lost
  }

  /** Begin, or begin again after the connection broke. */
  async request(): Promise<SessionRequest> {
    this.#invitation = await Invitation.open(placeFor(this.#vault), this.#key, inFuture(REQUEST_LASTS), OFFERS)
    return { reservation: this.chains.id, invitation: this.#invitation.frame }
  }

  async begin({ opening, invitation }: SessionReply): Promise<Uint8Array> {
    const place = placeFor(this.#vault)
    const expect = { author: this.#seller, me: this.#key.authority, invitation: this.#invitation, keep: this.#receipts }
    const reader = new Reader(place, expect, opening)
    const delivered = readU32(reader.label.subarray(32))
    if (bytesToHex(reader.label.subarray(0, 32)) !== this.chains.id) throw new Error('the answer is for another reservation')
    if (delivered > this.#paid) throw new Error('the seller claims to have delivered more than was paid')
    const lost = this.#lost + Math.max(0, delivered - this.#received)
    if (lost > this.maxLost) throw new Error('too much that was paid did not arrive')
    const answer = new Answer(place, invitation)
    if (!same(answer.reader, this.#seller)) throw new Error('somebody else answers')
    this.#out = await Source.open(place, this.#key, { answer, until: inFuture(DAY), window: 0 })
    this.#in = reader
    // What was on its way when a connection broke is lost. That is at most a window. The last payment is sent again.
    this.#lost = lost
    this.#received = Math.max(this.#received, delivered)
    this.#resend = true
    return this.#out.frame
  }

  /** Something for the seller, such as a question. */
  send(message: Data): Uint8Array {
    return this.#sending().data(cat(Uint8Array.of(DATA), Buffer.from(message)))
  }

  /**
   * Pay up to `window` units ahead of what has arrived. One hash covers any number of units. Undefined while the seller has
   * to deliver first, or when all units are paid.
   */
  pay(): Uint8Array | undefined {
    const units = Math.max(this.#paid, Math.min(this.#received + this.window, this.chains.units))
    if (units === this.#paid && !this.#resend) return undefined
    const chainOf = (n: number) => positionOf(n, this.chains.chainLength).chain
    const withPath = this.#resend || chainOf(units) !== chainOf(this.#paid)
    const { value, path = [] } = this.chains.payment(units, withPath)
    const frame = this.#sending().data(cat(Uint8Array.of(PAYMENT), u32(units), ...[value, ...path].map((x) => hexToBytes(x))))
    this.#paid = units
    this.#resend = false
    return frame
  }

  /** What the seller sent, or undefined if it was a receipt. */
  receive(frame: Uint8Array): Delivery | undefined {
    if (!this.#in) throw new Error('the session has not begun')
    const { kind, message, position } = this.#in.take(frame)
    if (kind === EventKind.CHECKPOINT) this.#in.settle()
    if (kind !== EventKind.MESSAGE) return undefined
    const units = readU32(message)
    if (units > this.#paid - this.#received) throw new Error('the seller claims to have delivered more than was paid')
    this.#received += units
    return { units, message: message.subarray(4), position }
  }

  /**
   * Proves to anybody that the seller sent this delivery for this stream: they need the four bytes with its units, the message,
   * and `Place.checkEvidence`. Only after a receipt that covers it.
   */
  evidence(position: bigint): Uint8Array {
    if (!this.#in) throw new Error('the session has not begun')
    return this.#in.evidence(position)
  }

  #sending(): Source {
    if (!this.#out) throw new Error('the session has not begun')
    return this.#out
  }
}

/** What a seller requires of a stream. Nothing else in a reservation can cause it a loss, except that a claim costs gas. */
export type SellerRequirements = {
  /** Whose vaults are accepted. Anybody can deploy a contract that only looks like a vault. */
  factory: Address
  token: Address
  payee: Address
  /** The least for one unit. */
  price: bigint
  /**
   * The longest chains that are accepted: 1,024 links if nothing else is said. For every link, a claim costs about 100 gas, and a
   * check of a payment one hash. With the longest possible chains, a claim costs more than 6 million gas.
   */
  maxChainLength?: number
  /**
   * How many seconds before the stream expires to stop: 4 hours if nothing else is said. It is the time left to claim, and after
   * it the money can go back to the buyer. With only minutes, somebody who fills the blocks until then could prevent the claim.
   */
  seconds?: number
}

/** What a seller has to store about a stream. It can be written as JSON. */
export type StreamRecord = { paid?: HashPayment | undefined; delivered: number }
type StreamState = { checker: PaymentChecker; delivered: number }

/** There is one record for each id, however it is written. */
function idOf(id: Hex): Hex {
  if (size(id) !== 32) throw new Error('this is not the id of a reservation')
  return bytesToHex(hexToBytes(id))
}

/** A seller. It has one record for each stream, so that nobody can use one payment in two sessions. */
export class Seller {
  readonly #key: Signer
  readonly #requirements: SellerRequirements
  readonly #saved: Map<Hex, StreamRecord>
  readonly #streams = new Map<Hex, StreamState>()

  /** `saved`: after a restart, what `records` returned before. */
  constructor(key: Signer, requirements: SellerRequirements, saved: Iterable<readonly [id: Hex, record: StreamRecord]> = []) {
    this.#key = key
    this.#requirements = requirements
    this.#saved = new Map([...saved].map(([id, record]) => [idOf(id), record]))
  }

  /**
   * What to save. After a crash, payments since the last time are lost, unless the buyer connects again. Deliveries since then are
   * not counted.
   */
  records(): [id: Hex, record: StreamRecord][] {
    const current = [...this.#streams].map(([id, s]) => [id, { paid: s.checker.last, delivered: s.delivered }] as const)
    return [...new Map<Hex, StreamRecord>([...this.#saved, ...current])]
  }

  /** Answer a buyer. This asks the chain whether the money is there and whether it is really the buyer's. */
  async accept(vault: Vault, { reservation: written, invitation }: SessionRequest): Promise<SellerSession> {
    const id = idOf(written)
    const place = placeFor(vault)
    const answer = new Answer(place, invitation)
    const [{ reservation, stream }, token, now] = await Promise.all([this.#load(vault, id), vault.token(), vault.now()])
    const { payee, price, maxChainLength = 1024, seconds = 4 * 3600 } = this.#requirements
    if (token.toLowerCase() !== this.#requirements.token.toLowerCase()) throw new Error('this stream pays with another token')
    if (reservation.payee.toLowerCase() !== payee.toLowerCase()) throw new Error('this stream pays somebody else')
    if (reservation.price < price) throw new Error('this stream pays too little for a unit')
    if (reservation.chainLength > maxChainLength) throw new Error('the chains of this stream are too long')
    if (reservation.expiry < now + seconds) throw new Error('this stream expires too soon')
    const { authority } = await vault.node(reservation.node)
    if (!isAddressEqual(accountOf(signersOf(vault), answer.reader), authority))
      throw new Error('this stream belongs to somebody else')

    const mine = await Invitation.open(place, this.#key, inFuture(REQUEST_LASTS), OFFERS)
    const label = cat(hexToBytes(id), u32(stream.delivered))
    const source = await Source.open(place, this.#key, { answer, until: new Date(reservation.expiry * 1000), label })
    const ends = performance.now() + (reservation.expiry - seconds - now) * 1000
    return new SellerSession(vault, this.#key, stream, source, mine, answer.reader, ends)
  }

  /** Claim what was paid in a stream, up to now. */
  async claim(vault: Vault, id: Hex): Promise<TransactionReceipt> {
    return vault.claim((await this.#load(vault, idOf(id))).stream.checker)
  }

  /** For reservations that were released. */
  removeRecord(id: Hex): void {
    this.#saved.delete(idOf(id))
    this.#streams.delete(idOf(id))
  }

  async #load(vault: Vault, id: Hex) {
    if (!isAddressEqual(vault.factory, this.#requirements.factory) || !(await vault.isGenuine()))
      throw new Error('this is not a vault')
    const reservation = await vault.reservation(id)
    if (reservation.kind !== 2 || reservation.left === 0n) throw new Error('there is no such stream')
    let stream = this.#streams.get(id)
    if (!stream) {
      const { commitment: root, chainLength, treeHeight } = reservation
      const checker = new PaymentChecker({ id, root, chainLength, treeHeight })
      const saved = this.#saved.get(id)
      if (saved?.paid && !checker.accept(saved.paid)) throw new Error('the saved record does not belong to this stream')
      // At least what was claimed counts as delivered, also with an old record or without one. So nobody can use it a second time.
      stream = { checker, delivered: Math.max(saved?.delivered ?? 0, reservation.claimed) }
      this.#streams.set(id, stream)
    }
    return { reservation, stream }
  }
}

/** One connection to a buyer. */
export class SellerSession {
  readonly reply: SessionReply
  readonly #vault: VaultId
  readonly #key: Signer
  readonly #stream: StreamState
  readonly #out: Source
  readonly #invitation: Invitation
  readonly #buyer: Uint8Array
  readonly #ends: number
  #in: Reader | undefined

  /** @internal See `Seller.accept`. */
  constructor(
    vault: VaultId,
    key: Signer,
    stream: StreamState,
    out: Source,
    invitation: Invitation,
    buyer: Uint8Array,
    ends: number,
  ) {
    this.#vault = vault
    this.#key = key
    this.#stream = stream
    this.#out = out
    this.#invitation = invitation
    this.#buyer = buyer
    this.#ends = ends
    this.reply = { opening: out.frame, invitation: invitation.frame }
  }

  /** Units paid for so far, in all sessions of this stream. */
  get paid(): number {
    return this.#stream.checker.units
  }

  get delivered(): number {
    return this.#stream.delivered
  }

  begin(opening: Uint8Array): void {
    const expect = { author: this.#buyer, me: this.#key.authority, invitation: this.#invitation }
    this.#in = new Reader(placeFor(this.#vault), expect, opening)
  }

  /** What the buyer sent, or undefined if it was a payment. */
  receive(frame: Uint8Array): Uint8Array | undefined {
    if (!this.#in) throw new Error('the session has not begun')
    const { kind, message } = this.#in.take(frame)
    if (kind !== EventKind.MESSAGE) return undefined
    const body = message.subarray(1)
    if (message[0] === DATA) return body
    const hashes = Array.from({ length: Math.floor((body.length - 4) / 32) }, (_, i) =>
      bytesToHex(body.subarray(4 + 32 * i, 36 + 32 * i)),
    )
    const [value = '0x', ...path] = hashes
    const payment: HashPayment = { units: readU32(body), value, path }
    const { checker } = this.#stream
    if (payment.units > checker.units && !checker.accept(payment)) throw new Error('this is not a payment')
    return undefined
  }

  /**
   * The frames that deliver a message worth so many units: none while the buyer has to pay first. Now and then, one of them
   * is a receipt. When the stream is about to expire, this throws: then it is time to claim.
   */
  async deliver(message: Data, units = 1): Promise<Uint8Array[]> {
    if (!Number.isInteger(units) || units < 0) throw new RangeError('units are whole numbers')
    if (performance.now() > this.#ends) throw new Error('this stream expires soon')
    if (this.#stream.delivered + units > this.#stream.checker.units) return []
    this.#stream.delivered += units
    try {
      const frames = this.#out.room === 0 ? await this.#out.checkpoint(this.#key) : []
      return [...frames, this.#out.data(cat(u32(units), Buffer.from(message)))]
    } catch (e) {
      this.#stream.delivered -= units // nothing has left the seller
      throw e
    }
  }

  /** One signature for everything that was delivered since the last receipt. */
  async receipt(): Promise<Uint8Array> {
    const [frame] = await this.#out.checkpoint(this.#key)
    return frame!
  }
}
