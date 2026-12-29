import { keccak256, toBytes, type Hex } from 'viem'
import { leashAbi } from './abi.ts'

type Cause = {
  name?: string
  cause?: Cause
  code?: unknown
  shortMessage?: string
  details?: unknown
  raw?: Hex
  data?: { errorName?: string; args?: readonly unknown[] }
}

/** An error and everything behind it. An application may use a viem of its own, so this does not look at classes. */
function* causes(error: unknown): Generator<Cause> {
  for (let e = error as Cause | undefined; e && typeof e === 'object'; e = e.cause) yield e
}

/** What the node itself said. */
export const detailsOf = (error: unknown): string[] => [...causes(error)].map((e) => String(e.details ?? ''))

/**
 * Whether a contract has refused a call. Otherwise something else went wrong, such as the connection. This looks closer than viem,
 * for which an error inside of a node is a refusal too.
 */
export const isRefusal = (error: unknown): boolean =>
  [...causes(error)].some((e) => e.code === 3 || /^execution reverted/i.test(String(e.details)) || (e.raw ?? '0x') !== '0x')

/** Whether a node has refused a transaction. After any other error, for example of the connection, it can have arrived. */
export const isAnswer = (error: unknown): boolean => [...causes(error)].some((e) => e.code === -32000 || e.code === -32003)

/** The errors of the vault, of Solidity, and those that many tokens have (ERC-6093). */
const NAMES = new Map(
  [
    ...leashAbi.flatMap((x) => (x.type === 'error' ? [`${x.name}(${x.inputs.map((i) => i.type).join(',')})`] : [])),
    'Error(string)',
    'Panic(uint256)',
    'ERC20InsufficientBalance(address,uint256,uint256)',
    'ERC20InvalidSender(address)',
    'ERC20InvalidReceiver(address)',
  ].map((signature) => [keccak256(toBytes(signature)).slice(0, 10), signature.split('(')[0]!] as const),
)

/** Whether a reason is one of the errors of the vault. */
export const isOfVault = (reason: string): boolean => leashAbi.some((x) => x.type === 'error' && x.name === reason.split(' ')[0])

/** The error behind the first four bytes of an answer. Without an answer, the call had too little gas. */
export const nameOf = (err: Hex): string => NAMES.get(err) ?? (err === '0x00000000' ? 'NoReason' : `reverted with ${err}`)

/** The contract's own words for a refusal, such as "OverCap 3", or else what went wrong. */
export function reasonOf(error: unknown): string {
  const all = [...causes(error)]
  for (const { data, raw = '0x' } of all) {
    if (data?.errorName) return [data.errorName, ...(data.args ?? []).map(String)].join(' ')
    if (raw !== '0x') return nameOf(raw.slice(0, 10) as Hex)
  }
  // The whole message of viem contains everything that was sent, and the address of the node, in which there can be a secret.
  const short = all[0]?.shortMessage
  if (!short) return error instanceof Error ? error.message : String(error)
  const details = detailsOf(error).filter((d) => d && !short.includes(d))
  return [short, ...details.slice(-1)].join(' ')
}
