import {
  encodeFunctionData,
  hexToBytes,
  isAddressEqual,
  keccak256,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type Transport,
  type WalletClient,
} from 'viem'
import { getTransactionCount } from 'viem/actions'
import { detailsOf, isAnswer } from './errors.ts'

/** A wallet client of viem, with an account that pays for gas and makes the calls itself, not through a contract. */
export type Relayer = WalletClient<Transport, Chain, Account>
export type Call = { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] }

/** No transaction may use more gas than this. */
const MAX_GAS = 2n ** 24n

/** The last job of each name, as long as it is not finished. */
const last = new Map<string, Promise<unknown>>()

/** Jobs with the same name wait for each other. */
export function inTurn<T>(name: string, job: () => Promise<T>): Promise<T> {
  const result = (last.get(name) ?? Promise.resolve()).then(job)
  const turn = result.then(
    () => {},
    () => {},
  )
  last.set(name, turn)
  void turn.then(() => last.get(name) === turn && last.delete(name))
  return result
}

/** How often to try something for which several programs compete, such as the next number of a key. */
export const TURNS = 20

/** What a node says if the number of a transaction was used, if another one that waits has it, and if it has this one already. */
const [USED, TAKEN, KNOWN] = [/nonce too low/i, /replacement transaction underpriced/i, /already known|already imported/i]

/**
 * Make a call and wait until it was carried out. It is tried first, so that a refusal comes back as the contract's own error and
 * costs nothing. `onSend` is called just before the transaction leaves this program. The receipt is always that of this call,
 * even if the relayer names another transaction, or has replaced it.
 *
 * The transactions of one account have numbers. So they wait for each other here, whatever they do. Another program may use the same
 * account, and take the number first. Then this takes the next one, but not if `once` is set: for calls that must not be made twice.
 */
export function transact(
  reader: PublicClient,
  relayer: Relayer,
  what: Call,
  onSend = () => {},
  once = false,
): Promise<TransactionReceipt> {
  return inTurn(`${relayer.chain.id} ${relayer.account.address}`, async () => {
    for (let attempt = 1; ; attempt++) {
      const again = !once && attempt < TURNS
      const sent = await send(reader, relayer, what, onSend, again)
      const receipt = sent && (await arrival(reader, relayer, what, sent))
      if (receipt) return receipt
      if (!again) throw new Error('another transaction of the relayer has used the number of this one, so it was not carried out')
      await sleep(Number(random(9)) + 50) // different programs should not try again at the same moment
    }
  })
}

/** A transaction. If this program has signed it, its number and all that a node needs are known too. */
type Sent = { hash: Hex; own?: { nonce: number; serializedTransaction: Hex } }

/** The transaction that makes the call, or undefined if its number was used by another one and `again` is set. */
async function send(
  reader: PublicClient,
  relayer: Relayer,
  what: Call,
  onSend: () => void,
  again: boolean,
): Promise<Sent | undefined> {
  const { account } = relayer
  const { address } = account
  const call = { ...what, account }
  // The relayer's node may not have its last transaction yet, and would give the same number again.
  const counts = isCounted(account)
    ? [getTransactionCount(relayer, { address, blockTag: 'pending' }), reader.getTransactionCount({ address })]
    : []
  // The estimate also says why the contract refuses a call. It needs no prices, so viem does not have to ask for them.
  const [estimate, ...numbers] = await Promise.all([reader.estimateContractGas({ ...call, prepare: false } as never), ...counts])
  // Some room, because the vault can change before this arrives. What is left over is not paid for.
  const wanted = estimate + estimate / 4n + random(16)
  const gas = wanted < MAX_GAS ? wanted : MAX_GAS
  if (!numbers.length) {
    onSend()
    return { hash: await relayer.writeContract({ ...call, gas } as never) }
  }
  // It is signed here, so its hash is known, whatever the node answers.
  const nonce = Math.max(...numbers)
  const transaction = { account, to: what.address, data: encodeFunctionData(what as never), gas, nonce }
  const serializedTransaction = await relayer.signTransaction(
    (await relayer.prepareTransactionRequest(transaction as never)) as never,
  )
  const hash = keccak256(serializedTransaction)
  const sent = { hash, own: { nonce, serializedTransaction } }
  onSend()
  try {
    await relayer.sendRawTransaction({ serializedTransaction })
    return sent
  } catch (e) {
    const said = detailsOf(e).join(' ')
    const isTaken = USED.test(said) || TAKEN.test(said)
    if (KNOWN.test(said)) return sent
    // The answer can get lost although the transaction has arrived, and somebody on the way can send it twice.
    const receipt = () => reader.getTransactionReceipt({ hash })
    const patience = isTaken ? 1000 : BEHIND
    if ((isTaken || !isAnswer(e)) && (await found(reader, receipt, { patience }).catch(() => undefined))) return sent
    // Otherwise the number belongs to another transaction, and this one can never be carried out.
    if (again && isTaken) return undefined
    throw e
  }
}

/** For how many milliseconds to wait for a transaction at most, and after how many to give it to the node again. */
const [LONGEST, AGAIN] = [180_000, 10_000]

/**
 * The receipt of a transaction, or undefined if another one has used its number. Then this one will never be carried out: nodes drop it
 * without a word, and viem would go on to wait for it.
 */
async function wait(reader: PublicClient, relayer: Relayer, { hash, own }: Sent): Promise<TransactionReceipt | undefined> {
  if (!own) return reader.waitForTransactionReceipt({ hash, timeout: LONGEST })
  const { address } = relayer.account
  const receipt = () => reader.getTransactionReceipt({ hash })
  const pause = reader.pollingInterval
  let [problem, repeat] = [undefined as unknown, Math.min(AGAIN, 10 * pause)]
  for (const begin = performance.now(); ; await sleep(pause)) {
    try {
      const [arrived, count] = await Promise.all([receipt().catch(ifMissing), reader.getTransactionCount({ address })])
      // The node that has given the receipt can be behind the one that has counted.
      if (arrived || count > own.nonce) return arrived ?? (await found(reader, receipt).catch(ifMissing))
    } catch (e) {
      problem = e // the connection may come back
    }
    const waited = performance.now() - begin
    if (waited > LONGEST)
      throw new Error(`transaction ${hash} was not carried out for ${LONGEST / 1000} seconds`, { cause: problem })
    if (waited < repeat) continue
    // A node can also drop a transaction because it has too many. This is the same one, so it is carried out once.
    repeat += Math.min(AGAIN, 10 * pause)
    await relayer.sendRawTransaction({ serializedTransaction: own.serializedTransaction }).catch(() => {})
  }
}
const ifMissing = (e: unknown): undefined => {
  if ((e as Error).name !== 'TransactionReceiptNotFoundError') throw e
}

async function arrival(reader: PublicClient, relayer: Relayer, what: Call, sent: Sent): Promise<TransactionReceipt | undefined> {
  const call = { ...what, account: relayer.account }
  const receipt = await wait(reader, relayer, sent)
  if (!receipt) return undefined
  const hash = receipt.transactionHash
  const { to, input } = await found(reader, () => reader.getTransaction({ hash }))
  const asked = encodeFunctionData(what as never).toLowerCase()
  if (!to || !isAddressEqual(to, what.address) || !input.toLowerCase().startsWith(asked)) {
    throw new Error(`transaction ${hash} does not make this call`)
  }
  if (receipt.status === 'success') return receipt
  await reader.simulateContract(call as never) // something came in between, and this says what
  throw new Error(`transaction ${hash} failed`)
}

/** Wallets count their transactions themselves, and so does an account with a nonce manager of viem. */
const isCounted = (account: Account): boolean => account.type === 'local' && !account.nonceManager

export const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** How many milliseconds to wait before asking again. A node that is behind has the next block soon. */
export const shortly = (reader: PublicClient): number => Math.min(reader.pollingInterval, 250)

/** In how many blocks to look for an event at once. Many nodes do not search in more. */
export const BLOCKS_AT_ONCE = 100n

/** For how many milliseconds a node may be behind another one. */
const BEHIND = 5000

/**
 * Ask for something that is on the chain. The node that answers now can be behind the one that has shown it. If it may as well not
 * exist, let the pauses `grow`, so that nobody can make this program ask a lot of questions, or have less `patience`.
 */
export async function found<T>(
  reader: PublicClient,
  question: () => Promise<T>,
  { grow = 1, patience = BEHIND } = {},
): Promise<T> {
  const end = performance.now() + Math.min(patience, 400 * reader.pollingInterval)
  for (let pause = shortly(reader); ; pause *= grow) {
    try {
      return await question()
    } catch (e) {
      if (performance.now() + pause > end) throw e
      await sleep(pause)
    }
  }
}

/** A random number with so many bits. With it in the gas, two equal requests or transactions are never taken for one. */
export const random = (bits: number): bigint => BigInt(crypto.getRandomValues(new Uint32Array(1))[0]! >>> (32 - bits))

/** What a transaction costs before anything is carried out. */
export const costOfData = (data: Hex): bigint => hexToBytes(data).reduce((sum, b) => sum + (b ? 16n : 4n), 21_000n)
