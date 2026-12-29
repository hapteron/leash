import { keccak_256 } from '@noble/hashes/sha3.js'
import { bytesToHex, hexToBytes, type Hex } from 'viem'

/**
 * Paying by hash. A stream has `2^treeHeight` hash chains of `chainLength` links each. Whoever sends the link for n units
 * has paid for n units. The definitions are those of contracts/src/HashChains.sol.
 *
 * This is what the vault knows of a stream: the id of the reservation, and the Merkle root of all chains.
 */
export type StreamCommitment = { id: Hex; root: Hex; chainLength: number; treeHeight: number }

/** What a buyer sends to have paid for n units in total: 32 bytes, plus the Merkle path for the first link of a chain. */
export type HashPayment = { units: number; value: Hex; path?: Hex[] }

function hash(a: Uint8Array, b: Uint8Array): Uint8Array {
  const input = new Uint8Array(64)
  input.set(a)
  input.set(b, 32)
  return keccak_256(input)
}

/**
 * A chain: every link is the hash of the next one, and link 0 is hashed once more to become a leaf of the tree. The salt is
 * hashed into every link, so a link is worth nothing in another chain or in another reservation.
 */
function saltOf(id: Uint8Array, chain: number): Uint8Array {
  const number = new Uint8Array(32)
  new DataView(number.buffer).setUint32(28, chain)
  return hash(id, number)
}

const same = (a: Uint8Array, b: Uint8Array): boolean => a.every((x, i) => x === b[i])

/** Two nodes of the tree. The smaller one comes first, whichever is on the left. */
const pair = (a: Uint8Array, b: Uint8Array): Uint8Array => (bytesToHex(a) < bytesToHex(b) ? hash(a, b) : hash(b, a))

/** 32 bytes from an untrusted peer, or undefined. */
const word = (x: unknown): Uint8Array | undefined =>
  typeof x === 'string' && /^0x[0-9a-f]{64}$/i.test(x) ? hexToBytes(x as Hex) : undefined

/** Which link is worth n units: the last link of a chain rather than link 0 of the next. */
export function positionOf(units: number, chainLength: number): { chain: number; link: number } {
  const chain = Math.floor((units - 1) / chainLength)
  return { chain, link: units - chain * chainLength }
}

/**
 * Chains for at least this many units, and at most one of a hundred more. The number of chains is a power of two, so not every number is
 * possible. They are short enough that a claim costs little.
 */
export function shapeOf(units: number): { chainLength: number; treeHeight: number } {
  if (!(Number.isInteger(units) && units >= 1 && units <= 2 ** 31)) throw new RangeError('a stream has 1 to 2^31 units')
  const treeHeight = Math.max(0, Math.ceil(Math.log2(units / 256)))
  return { chainLength: Math.ceil(units / 2 ** treeHeight), treeHeight }
}

/** The buyer's side: every payment of one stream, computed in advance. */
export class HashChains implements StreamCommitment {
  readonly id: Hex
  readonly chainLength: number
  readonly treeHeight: number
  readonly units: number
  readonly root: Hex
  readonly #seed: Uint8Array
  readonly #levels: Uint8Array[][]
  #current: { chain: number; links: Uint8Array[] } = { chain: -1, links: [] }

  constructor(id: Hex, seed: Hex, chainLength: number, treeHeight: number) {
    if (!(
      chainLength >= 1 &&
      chainLength <= 0xffff &&
      treeHeight >= 0 &&
      treeHeight <= 31 &&
      chainLength * 2 ** treeHeight <= 0xffffffff
    )) {
      throw new RangeError('a chain has 1 to 65535 links and a stream at most 2^32 - 1 units')
    }
    this.id = bytesToHex(hexToBytes(id)) // always in small letters
    this.chainLength = chainLength
    this.treeHeight = treeHeight
    this.units = chainLength * 2 ** treeHeight
    this.#seed = hexToBytes(seed)
    let level: Uint8Array[] = []
    for (let chain = 0; chain < 2 ** treeHeight; chain++) {
      const salt = saltOf(hexToBytes(id), chain)
      let link = this.#last(chain)
      for (let k = chainLength; k >= 0; k--) link = hash(salt, link)
      level.push(link)
    }
    this.#levels = [level]
    while (level.length > 1) {
      const next: Uint8Array[] = []
      for (let i = 0; i < level.length; i += 2) next.push(pair(level[i]!, level[i + 1]!))
      this.#levels.push((level = next))
    }
    this.root = bytesToHex(level[0]!)
  }

  /** The payment for `units` units in total. The seller needs the path for the first link that it gets of each chain. */
  payment(units: number, withPath: boolean): HashPayment {
    if (!(Number.isInteger(units) && units >= 1 && units <= this.units)) throw new RangeError('no such link')
    const { chain, link } = positionOf(units, this.chainLength)
    const value = bytesToHex(this.#linksOf(chain)[link]!)
    return withPath ? { units, value, path: this.path(chain) } : { units, value }
  }

  path(chain: number): Hex[] {
    return this.#levels.slice(0, -1).map((level, l) => bytesToHex(level[(chain >>> l) ^ 1]!))
  }

  /** Secret: the last link of a chain. All its other links are computed from it. */
  #last(chain: number): Uint8Array {
    const input = new Uint8Array(96)
    input.set(this.#seed)
    input.set(hexToBytes(this.id), 32)
    new DataView(input.buffer).setUint32(92, chain)
    return keccak_256(input)
  }

  #linksOf(chain: number): Uint8Array[] {
    if (this.#current.chain !== chain) {
      const salt = saltOf(hexToBytes(this.id), chain)
      const links = new Array<Uint8Array>(this.chainLength + 1)
      links[this.chainLength] = this.#last(chain)
      for (let k = this.chainLength; k > 0; k--) links[k - 1] = hash(salt, links[k]!)
      this.#current = { chain, links }
    }
    return this.#current.links
  }
}

/** The seller's side: checks each payment as it arrives, usually with a single hash. */
export class PaymentChecker {
  readonly commitment: StreamCommitment
  #last: { chain: number; link: number; value: Uint8Array } | undefined
  #path: Hex[] = []
  #units = 0

  constructor(commitment: StreamCommitment) {
    this.commitment = commitment
  }

  /** Units paid for so far. */
  get units(): number {
    return this.#units
  }

  /** The last payment with its path. Another checker can continue from it. */
  get last(): HashPayment | undefined {
    return this.#last && { units: this.#units, value: bytesToHex(this.#last.value), path: this.#path }
  }

  /** Check a payment and store it. Returns false, and stores nothing, unless it is genuine and worth more than the last one. */
  accept(payment: HashPayment): boolean {
    const { chainLength, treeHeight, root } = this.commitment
    const value = word(payment.value)
    if (
      !value ||
      !Number.isInteger(payment.units) ||
      payment.units <= this.#units ||
      payment.units > chainLength * 2 ** treeHeight
    ) {
      return false
    }
    const { chain, link } = positionOf(payment.units, chainLength)
    const last = this.#last?.chain === chain ? this.#last : undefined
    const salt = saltOf(hexToBytes(this.commitment.id), chain)
    let x = value
    for (let k = link; k > (last?.link ?? -1); k--) x = hash(salt, x) // without an earlier link, up to the leaf
    if (last) {
      if (!same(x, last.value)) return false
    } else {
      const path = payment.path?.map(word)
      if (path?.length !== treeHeight) return false
      for (const sibling of path) {
        if (!sibling) return false
        x = pair(x, sibling)
      }
      if (!same(x, hexToBytes(root))) return false
      this.#path = payment.path!
    }
    this.#last = { chain, link, value }
    this.#units = payment.units
    return true
  }

  /** The arguments of `claim` for everything received so far. */
  claim(): readonly [id: Hex, chain: bigint, link: bigint, value: Hex, path: Hex[]] | undefined {
    if (!this.#last) return undefined
    const { chain, link, value } = this.#last
    return [this.commitment.id, BigInt(chain), BigInt(link), bytesToHex(value), this.#path]
  }
}
