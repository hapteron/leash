import { readFileSync } from 'node:fs'
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  getContract,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import type { Relayer } from '../sdk/index.ts'
import { Devnet } from './chain.ts'

export const artifact = (name: string) =>
  JSON.parse(readFileSync(new URL(`../contracts/out/${name}.sol/${name}.json`, import.meta.url), 'utf8')) as {
    abi: Abi
    bytecode: { object: Hex }
  }

export const dollarAbi = [
  {
    type: 'function',
    name: 'mint',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ type: 'bool' }],
  },
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'authorizationState',
    stateMutability: 'view',
    inputs: [
      { name: 'authorizer', type: 'address' },
      { name: 'nonce', type: 'bytes32' },
    ],
    outputs: [{ type: 'bool' }],
  },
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

/** A new local chain with the factory, a test dollar, and accounts that can pay for gas. */
export async function startEnvironment() {
  const chain = await Devnet.start()
  const network = defineChain({
    id: chain.chainId,
    name: 'local chain',
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    rpcUrls: { default: { http: [] } },
  })
  const reader = createPublicClient({ chain: network, transport: chain.transport, pollingInterval: 5 }) as PublicClient
  const account = async (): Promise<Relayer> => {
    const wallet = createWalletClient({
      account: privateKeyToAccount(generatePrivateKey()),
      chain: network,
      transport: chain.transport,
    })
    await chain.fund(wallet.account.address, 10n ** 18n)
    return wallet
  }
  const relayer = await account()
  const deploy = async (name: string): Promise<Address> => {
    const { abi, bytecode } = artifact(name)
    const hash = await relayer.deployContract({ abi, bytecode: bytecode.object })
    const receipt = await reader.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') throw new Error(`deploying ${name} failed`)
    return receipt.contractAddress!
  }
  const factory = await deploy('LeashFactory')
  const usd = getContract({ address: await deploy('TestDollar'), abi: dollarAbi, client: { public: reader, wallet: relayer } })
  return { chain, reader, relayer, account, deploy, factory, usd }
}

export type Environment = Awaited<ReturnType<typeof startEnvironment>>
