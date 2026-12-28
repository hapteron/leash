import {
  encodeFunctionData,
  hexToBytes,
  isAddressEqual,
  withRetry,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type Transport,
  type WalletClient,
} from 'viem'

/** A wallet client of viem, with an account that pays for gas and makes the calls itself, not through a contract. */
export type Relayer = WalletClient<Transport, Chain, Account>
export type Call = { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] }

/** No transaction may use more gas than this. */
const MAX_GAS = 2n ** 24n

/** The last transaction of each account. */
const last = new Map<string, Promise<unknown>>()

/**
 * Make a call and wait until it was carried out. It is tried first, so that a refusal comes back as the contract's own error and
 * costs nothing. `onSend` is called just before the transaction leaves this program. The receipt is always that of this call,
 * even if the relayer names another transaction, or has replaced it.
 *
 * The transactions of one account have numbers. So they wait for each other here, whatever they do.
 */
export function transact(reader: PublicClient, relayer: Relayer, what: Call, onSend = () => {}): Promise<TransactionReceipt> {
  const id = `${relayer.chain.id} ${relayer.account.address}`
  const receipt = (last.get(id) ?? Promise.resolve()).then(() => carryOut(reader, relayer, what, onSend))
  last.set(
    id,
    receipt.catch(() => {}),
  )
  return receipt
}

async function carryOut(reader: PublicClient, relayer: Relayer, what: Call, onSend: () => void): Promise<TransactionReceipt> {
  const call = { ...what, account: relayer.account }
  await reader.simulateContract(call as never)
  const estimate = await reader.estimateContractGas(call as never)
  // Some room, because the vault can change before this arrives. What is left over is not paid for.
  const wanted = estimate + estimate / 4n + random(16)
  const gas = wanted < MAX_GAS ? wanted : MAX_GAS
  onSend()
  const receipt = await reader.waitForTransactionReceipt({ hash: await relayer.writeContract({ ...call, gas } as never) })
  const hash = receipt.transactionHash
  // The node that answers now can be behind the one that had the receipt.
  const { to, input } = await withRetry(() => reader.getTransaction({ hash }), { retryCount: 5, delay: reader.pollingInterval })
  const asked = encodeFunctionData(what as never).toLowerCase()
  if (!to || !isAddressEqual(to, what.address) || !input.toLowerCase().startsWith(asked)) {
    throw new Error(`transaction ${hash} does not make this call`)
  }
  if (receipt.status === 'success') return receipt
  await reader.simulateContract(call as never) // something came in between, and this says what
  throw new Error(`transaction ${hash} failed`)
}

/** A random number with so many bits. With it in the gas, two equal requests or transactions are never taken for one. */
export const random = (bits: number): bigint => BigInt(crypto.getRandomValues(new Uint32Array(1))[0]! >>> (32 - bits))

/** What a transaction costs before anything is carried out. */
export const costOfData = (data: Hex): bigint => hexToBytes(data).reduce((sum, b) => sum + (b ? 16n : 4n), 21_000n)

type Cause = {
  name?: string
  cause?: Cause
  code?: unknown
  details?: unknown
  raw?: Hex
  data?: { errorName?: string; args?: readonly unknown[] }
}

/** An error and everything behind it. An application may use a viem of its own, so this does not look at classes. */
function* causes(error: unknown): Generator<Cause> {
  for (let e = error as Cause | undefined; e && typeof e === 'object'; e = e.cause) yield e
}

/**
 * Whether a contract has refused a call. Otherwise something else went wrong, such as the connection. This looks closer than viem,
 * for which an error inside of a node is a refusal too.
 */
export const isRefusal = (error: unknown): boolean =>
  [...causes(error)].some((e) => e.code === 3 || /^execution reverted/i.test(String(e.details)) || (e.raw ?? '0x') !== '0x')

/** The contract's own words for a refusal, such as "OverCap 3", or else the message of the error. */
export function reasonOf(error: unknown): string {
  for (const { data } of causes(error)) {
    if (data?.errorName) return [data.errorName, ...(data.args ?? []).map(String)].join(' ')
  }
  return error instanceof Error ? error.message : String(error)
}
