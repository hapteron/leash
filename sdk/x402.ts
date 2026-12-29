import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  parseEventLogs,
  stringToHex,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem'
import { BLOCKS_AT_ONCE, found } from './calls.ts'
import { isRefusal } from './errors.ts'
import type { OneTimePayment, VaultId } from './request.ts'
import type { Vault } from './vault.ts'

/** The parts of x402 version 2 that a one-time payment needs: scheme "exact" on an EIP-3009 token. */
export type Requirement = {
  scheme: string
  network: string
  amount: string
  asset: Address
  payTo: Address
  maxTimeoutSeconds: number
  extra?: Record<string, unknown>
}
export type Resource = { url: string; description?: string; mimeType?: string }
export type PaymentRequired = { x402Version: 2; error?: string; resource: Resource; accepts: Requirement[] }
export type PaymentPayload = {
  x402Version: 2
  resource: Resource
  accepted: Requirement
  payload: {
    signature: Hex
    authorization: { from: Address; to: Address; value: string; validAfter: string; validBefore: string; nonce: Hex }
  }
}

export const HEADERS = {
  required: 'PAYMENT-REQUIRED',
  payment: 'PAYMENT-SIGNATURE',
  response: 'PAYMENT-RESPONSE',
} as const

export const toHeader = (value: unknown): string =>
  btoa(Array.from(new TextEncoder().encode(JSON.stringify(value)), (b) => String.fromCharCode(b)).join(''))
export const fromHeader = <T>(header: string): T =>
  JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(header), (c) => c.charCodeAt(0)))) as T

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The first thing in the list of a shop that a vault can pay: on its chain, and in its token. */
export function chooseRequirement(required: PaymentRequired, vault: VaultId, token: Address): Requirement {
  const network = `eip155:${vault.chainId}`
  const found = required.accepts.find((r) => r.scheme === 'exact' && r.network === network && same(r.asset, token))
  if (!found) throw new Error('this shop does not accept the token of this vault')
  return found
}

/** What is sent in place of a signature: the tag, the id of the reservation, the secret. The vault checks it (ERC-1271). */
export const oneTimePaymentSignature = ({ id, secret }: Pick<OneTimePayment, 'id' | 'secret'>): Hex =>
  encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }],
    [stringToHex('LEASH', { size: 32 }), id, secret],
  )

/** The payment that a shop asked for. Its money has to be reserved on chain already. */
export function createPaymentPayload(
  required: PaymentRequired,
  accepted: Requirement,
  vault: Address,
  payment: OneTimePayment,
): PaymentPayload {
  return {
    x402Version: 2,
    resource: required.resource,
    accepted,
    payload: {
      signature: oneTimePaymentSignature(payment),
      authorization: {
        from: vault,
        to: payment.payee,
        value: payment.amount.toString(),
        validAfter: '0',
        validBefore: payment.expiry.toString(),
        nonce: payment.id,
      },
    },
  }
}

/**
 * What a token with EIP-3009 offers for one-time payments. There is a second `transferWithAuthorization`, with the three parts of a
 * signature of a wallet. It does not work for vaults.
 */
export const paymentAbi = [
  {
    type: 'function',
    name: 'transferWithAuthorization',
    stateMutability: 'nonpayable',
    outputs: [],
    inputs: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'validAfter', type: 'uint256' },
      { name: 'validBefore', type: 'uint256' },
      { name: 'nonce', type: 'bytes32' },
      { name: 'signature', type: 'bytes' },
    ],
  },
  {
    type: 'function',
    name: 'authorizationState',
    stateMutability: 'view',
    outputs: [{ type: 'bool' }],
    inputs: [
      { name: 'authorizer', type: 'address' },
      { name: 'nonce', type: 'bytes32' },
    ],
  },
  {
    type: 'event',
    name: 'AuthorizationUsed',
    inputs: [
      { name: 'authorizer', type: 'address', indexed: true },
      { name: 'nonce', type: 'bytes32', indexed: true },
    ],
  },
  {
    type: 'event',
    name: 'Transfer',
    inputs: [
      { name: 'from', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'value', type: 'uint256' },
    ],
  },
] as const

/** The arguments with which anyone can collect the payment at the token. */
export const collectArgs = ({ payload: { signature, authorization: a } }: PaymentPayload) =>
  [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, signature] as const

/**
 * Why a payment cannot be collected.
 *
 * - `NotAPayment`: something is missing or cannot be read.
 * - `WrongPayee`, `TooLittle`: it is not what the shop asked for.
 * - `Collected`: the money has been paid out. If this is the same order as before, see `findCollection`.
 * - `Expired`: it is too late.
 * - `NotConfirmed`: the vault does not confirm the payment. If the agent has reserved the money just now, the node may not know it yet.
 *   Only then does it help to ask again.
 */
export type PaymentProblem = 'NotAPayment' | 'WrongPayee' | 'TooLittle' | 'Collected' | 'Expired' | 'NotConfirmed'

/**
 * Whether a payment is what the shop `asked` for, and whether the token would carry it out now. The result is undefined if everything is
 * right. Nothing is sent. `asked` has to come from the shop itself, because everything in the payment comes from the buyer. Even if there is
 * no problem, deliver only when the money has come: see `wasCollected`.
 */
export async function problemWith(
  reader: PublicClient,
  payment: PaymentPayload,
  asked: Requirement,
): Promise<PaymentProblem | undefined> {
  const { asset: address } = asked
  let args
  try {
    const { to, value } = payment.payload.authorization
    if (!same(to, asked.payTo)) return 'WrongPayee'
    if (BigInt(value) < BigInt(asked.amount)) return 'TooLittle'
    const data = encodeFunctionData({ abi: paymentAbi, functionName: 'transferWithAuthorization', args: collectArgs(payment) })
    args = decodeFunctionData({ abi: paymentAbi, data }).args as ReturnType<typeof collectArgs>
  } catch {
    return 'NotAPayment'
  }
  try {
    // Some tokens, such as USDG, do not fail if a payment is collected again. So this has to be asked.
    const state = [args[0], args[5]] as const
    const [isUsed, { timestamp }] = await Promise.all([
      reader.readContract({ address, abi: paymentAbi, functionName: 'authorizationState', args: state }),
      reader.getBlock(),
    ])
    if (isUsed) return 'Collected'
    if (args[4] <= timestamp) return 'Expired'
    await reader.simulateContract({ address, abi: paymentAbi, functionName: 'transferWithAuthorization', args })
    return undefined
  } catch (e) {
    if (isRefusal(e)) return 'NotConfirmed'
    throw e // this is not known, for example because there is no connection
  }
}

/** Whether there is no problem with a payment: see `problemWith`, which also says what is wrong. */
export const canCollect = async (reader: PublicClient, payment: PaymentPayload, asked: Requirement): Promise<boolean> =>
  (await problemWith(reader, payment, asked)) === undefined

/**
 * Whether this transaction has collected the payment, and the payee got at least what the shop `asked` for. It is not enough that the
 * transaction succeeded: some tokens, such as USDG, do not fail if a payment is collected again, but then no money moves.
 */
export function wasCollected(receipt: TransactionReceipt, payment: PaymentPayload, asked: Requirement): boolean {
  const { from, nonce } = payment.payload.authorization
  const logs = parseEventLogs({ abi: paymentAbi, logs: receipt.logs }).filter((l) => same(l.address, asked.asset))
  const used = logs.findIndex(
    (l) => l.eventName === 'AuthorizationUsed' && same(l.args.authorizer, from) && same(l.args.nonce, nonce),
  )
  // Tokens first mark a payment as used, and then move the money. One transaction can collect several payments, and what the payment says
  // about its amount comes from the buyer. So only the transfer right behind it counts.
  const moved = used < 0 ? undefined : logs[used + 1]
  return (
    moved?.eventName === 'Transfer' &&
    same(moved.args.from, from) &&
    same(moved.args.to, asked.payTo) &&
    moved.args.value >= BigInt(asked.amount)
  )
}

/**
 * The transaction that has collected a payment, whoever sent it, or undefined if the money has not come. Anybody who has seen a payment can
 * collect it for the payee, and a shop that was stopped may not know what became of its own transaction. `since`: the block in which the
 * shop got the payment, or an earlier one. This throws if the payment was collected before.
 */
export async function findCollection(
  reader: PublicClient,
  payment: PaymentPayload,
  asked: Requirement,
  since: bigint,
): Promise<TransactionReceipt | undefined> {
  const { from: authorizer, nonce } = payment.payload.authorization
  const { asset: address } = asked
  const [event] = paymentAbi.filter((x) => x.name === 'AuthorizationUsed')
  return found(reader, async () => {
    const latest = await reader.getBlockNumber({ cacheTime: 0 })
    for (let fromBlock = since; fromBlock <= latest; fromBlock += BLOCKS_AT_ONCE) {
      const end = fromBlock + BLOCKS_AT_ONCE - 1n
      const where = { address, event: event!, args: { authorizer, nonce }, fromBlock, toBlock: end < latest ? end : latest }
      const [log] = await reader.getLogs(where)
      if (!log) continue
      const receipt = await reader.getTransactionReceipt({ hash: log.transactionHash })
      return wasCollected(receipt, payment, asked) ? receipt : undefined
    }
    const state = { address, abi: paymentAbi, functionName: 'authorizationState', args: [authorizer, nonce] } as const
    if (!(await reader.readContract(state))) return undefined
    // Nodes do not say that they are behind when they are asked for events.
    throw new Error(`the payment was collected, but not since block ${since}, or this node does not have the block yet`)
  })
}

/**
 * What became of a one-time payment, for the agent that made it. If the shop did not deliver, ask this before you pay again.
 *
 * - `NotReserved`: the vault does not know it, or the node does not know it yet.
 * - `Open`: the payee can still collect it.
 * - `Collected`: the payee has the money.
 * - `Expired`: nobody can collect it any more. `Vault.release` makes the money free again.
 * - `Released`: this has happened already.
 */
export type PaymentState = 'NotReserved' | 'Open' | 'Collected' | 'Expired' | 'Released'
export async function paymentState(vault: Vault, { id }: Pick<OneTimePayment, 'id'>): Promise<PaymentState> {
  const address = await vault.token()
  const { number: blockNumber, timestamp } = await vault.reader.getBlock()
  const [reservation, isCollected] = await Promise.all([
    vault.reservation(id),
    vault.reader.readContract({
      address,
      abi: paymentAbi,
      functionName: 'authorizationState',
      args: [vault.address, id],
      blockNumber,
    }),
  ])
  if (isCollected) return 'Collected'
  if (reservation.kind === 0) return 'NotReserved'
  if (reservation.left === 0n) return 'Released'
  return BigInt(reservation.expiry) <= timestamp ? 'Expired' : 'Open'
}
