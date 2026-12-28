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
import { isRefusal } from './calls.ts'
import type { OneTimePayment, VaultId } from './request.ts'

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

export const toHeader = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64')
export const fromHeader = <T>(header: string): T => JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as T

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

const transferAbi = [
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
] as const

const authorizationAbi = [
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
] as const

/** The arguments with which anyone can collect the payment at the token. */
export const collectArgs = ({ payload: { signature, authorization: a } }: PaymentPayload) =>
  [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, signature] as const

/**
 * Whether a payment is what the shop `asked` for, and whether the token would carry it out now. Nothing is sent. `asked` has to come
 * from the shop itself, because everything in the payment comes from the buyer. Even after a yes, deliver only when the money has
 * come: see `wasCollected`.
 */
export async function canCollect(reader: PublicClient, payment: PaymentPayload, asked: Requirement): Promise<boolean> {
  let data: Hex
  try {
    const { to, value } = payment.payload.authorization
    if (!same(to, asked.payTo) || BigInt(value) < BigInt(asked.amount)) return false
    data = encodeFunctionData({ abi: transferAbi, functionName: 'transferWithAuthorization', args: collectArgs(payment) })
  } catch {
    return false // this is no payment at all
  }
  const { args } = decodeFunctionData({ abi: transferAbi, data })
  const { asset: address } = asked
  const state = [args[0], args[5]] as const
  try {
    // Some tokens, such as USDG, do not fail if a payment is collected again. So this has to be asked.
    if (await reader.readContract({ address, abi: authorizationAbi, functionName: 'authorizationState', args: state }))
      return false
    await reader.simulateContract({ address, abi: transferAbi, functionName: 'transferWithAuthorization', args })
    return true
  } catch (e) {
    if (isRefusal(e)) return false
    throw e // this is not known, for example because there is no connection
  }
}

/**
 * Whether the transaction that called the token with `collectArgs(payment)` moved the money. It is not enough that the transaction
 * succeeded: some tokens, such as USDG, do not fail if a payment is collected again, but then no money moves.
 */
export function wasCollected(receipt: TransactionReceipt, payment: PaymentPayload, asked: Requirement): boolean {
  const { from, nonce } = payment.payload.authorization
  return parseEventLogs({ abi: authorizationAbi, eventName: 'AuthorizationUsed', logs: receipt.logs }).some(
    ({ address, args }) => same(address, asked.asset) && same(args.authorizer, from) && same(args.nonce, nonce),
  )
}
