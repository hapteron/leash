import { numberToHex, publicActions, type Hex, type PublicClient } from 'viem'
import { shortly } from './calls.ts'
import { detailsOf, isRefusal } from './errors.ts'

type Question = { method: string; params?: readonly unknown[] }

/** For so many milliseconds, this waits for a node that does not have a block yet. X Layer makes a block every second. */
const PATIENCE = 15_000
/** Questions about the state of the chain, and the place where they name a block. */
const PLACES: Record<string, number> = {
  eth_call: 1,
  eth_estimateGas: 1,
  eth_getBalance: 1,
  eth_getCode: 1,
  eth_getStorageAt: 2,
  eth_getTransactionCount: 1,
}
/** What different nodes say if they do not have a block. */
const NOT_THERE = /header not found|unknown block|block.*(not found|be found|out of ?range|beyond)/i

const made = new WeakMap<PublicClient, PublicClient>()

/**
 * Behind one address there are often several nodes, and some get a block later than others. So a program that has just paid could be
 * told that nothing was paid, or that its next payment is not valid. The reader that this returns does not give such answers: they
 * are never older than the last transaction whose receipt it has seen. Every `Vault` makes its own reader into such a one.
 *
 * This does not hold for events: a node that is behind says that there are none, and nothing shows that it is behind. So read them only up to
 * some blocks before the last one.
 */
export function upToDate(reader: PublicClient): PublicClient {
  const known = made.get(reader)
  if (known) return known
  const ask = reader.request as (question: Question, options?: unknown) => Promise<unknown>
  let last: { block: bigint; until: number } | undefined

  async function request({ method, params = [] }: Question, options?: unknown): Promise<unknown> {
    const place = PLACES[method]
    const isOpen = place !== undefined && (params[place] ?? 'latest') === 'latest'
    for (const end = performance.now() + PATIENCE; ; await new Promise((done) => setTimeout(done, shortly(reader)))) {
      const least = last && performance.now() < last.until ? last.block : undefined
      try {
        if (least === undefined || !isOpen) {
          const answer = await ask({ method, params }, options)
          if (method === 'eth_getTransactionReceipt') note(answer as { blockNumber: Hex } | null)
          const head = headIn(method, params, answer)
          if (least === undefined || head === undefined || head >= least) return answer
        } else {
          // No answer says from which block it is. So the question has to name one.
          const head = BigInt((await ask({ method: 'eth_blockNumber' })) as Hex)
          const block = numberToHex(head > least ? head : least)
          return await ask({ method, params: Object.assign([...params], { [place]: block }) }, options)
        }
      } catch (e) {
        if (isRefusal(e) || !detailsOf(e).some((x) => NOT_THERE.test(x)) || performance.now() > end) throw e
      }
    }
  }

  function note(receipt: { blockNumber: Hex } | null): void {
    const block = receipt && BigInt(receipt.blockNumber)
    if (block && !(last && last.block >= block)) last = { block, until: performance.now() + PATIENCE }
  }

  // On some chains, viem asks for the state of the block that is not finished yet. Then no question would name a block.
  const client = { ...reader, uid: `${reader.uid}.up-to-date`, experimental_blockTag: undefined, request }
  const result = Object.assign(client, publicActions(client as never)) as unknown as PublicClient
  made.set(reader, result).set(result, result)
  return result
}

/** The newest block that a node knows, if this was the question. */
function headIn(method: string, params: readonly unknown[], answer: unknown): bigint | undefined {
  if (method === 'eth_blockNumber') return BigInt(answer as Hex)
  if (method === 'eth_getBlockByNumber' && params[0] === 'latest') return BigInt((answer as { number: Hex }).number)
  return undefined
}
