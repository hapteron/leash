import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  stringToHex,
  type Address,
  type Hex,
  type PublicClient,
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

/** The arguments with which anyone can collect the payment at the token. */
export const collectArgs = ({ payload: { signature, authorization: a } }: PaymentPayload) =>
  [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, signature] as const

/**
 * Whether a payment is what the shop `asked` for, and whether the token would carry it out now. Nothing is sent. `asked` has to come
 * from the shop itself, because everything in the payment comes from the buyer. Even after a yes, deliver only when the transfer
 * has succeeded.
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
  try {
    await reader.simulateContract({ address: asked.asset, abi: transferAbi, functionName: 'transferWithAuthorization', args })
    return true
  } catch (e) {
    if (isRefusal(e)) return false
    throw e // this is not known, for example because there is no connection
  }
}
