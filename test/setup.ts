import assert from 'node:assert/strict'
import { before, beforeEach } from 'node:test'
import { zeroHash, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { startEnvironment, type Environment } from '../devnet/environment.ts'
import {
  Algorithm,
  Key,
  Vault,
  accountOf,
  emergencyHashOf,
  newSecret,
  reasonOf,
  rootStopHashOf,
  signersOf,
  stopHashOf,
  walletKey,
  type Buyer,
  type Draft,
  type Relayer,
  type Seller,
  type SellerRequirements,
  type Settings,
  type Signer,
} from '../sdk/index.ts'

export const USD = 1_000_000n
export const DAY = 86_400
export const PRICE = 100n
export const SHOP: Address = '0x5409000000000000000000000000000000005409'
export const EMERGENCY_ADDRESS: Address = '0x4ef6e00000000000000000000000000000004ef6'

export let env: Environment
/** Before every test: a new vault with 500 dollars. Its node 1 belongs to `agent`, with a cap of 50 and a floor of 10. */
export let vault: Vault
export let settings: Settings
export let root: Signer
export let agent: Signer
export let emergencySecret: Hex
export let stopSecret: Hex

export const postQuantum = () => Key.generate(Algorithm.ML_DSA_65)
export const hashBased = () => Key.generate(Algorithm.SLH_DSA_SHA2_128S)
export const classical = () => walletKey(privateKeyToAccount(generatePrivateKey()))
export const later = () => env.chain.now + DAY
export const height = () => env.reader.getBlockNumber({ cacheTime: 0 })
export const send = (draft: Draft, key: Signer) => vault.send(key, draft)
export const refused = (job: Promise<unknown>, why: RegExp) =>
  assert.rejects(job, (e) => why.test(reasonOf(e)) || assert.fail(reasonOf(e)))
export const balance = (who: Address) => env.usd.read.balanceOf([who])
export const limits = (cap: bigint, floor = 0n) => ({ cap: cap * USD, floor: floor * USD, expiry: later() + 30 * DAY })
export const account = (key: Signer) => accountOf(signersOf(vault), key.authority)

export type Write = Parameters<typeof env.relayer.writeContract>[0]
/** A relayer like the wallet of a browser, which signs its transactions and counts them. `write` is what it does with a call. */
export const walletWith = (write: (call: Write) => Promise<Hex>): Relayer =>
  ({
    ...env.relayer,
    account: { address: env.relayer.account.address, type: 'json-rpc' },
    writeContract: (call: Write) => write({ ...call, account: env.relayer.account } as Write),
  }) as Relayer

export async function newVault(salt: Hex, owner = root): Promise<Vault> {
  const made = await Vault.create(env.factory, settings, owner.authority, salt, env.reader, env.relayer)
  await env.usd.write.mint([made.address, 500n * USD])
  await made.recordDeposit()
  return made
}

/** Add agents below the owner. All of them get the same key. */
export async function addAgents(n: number, key: Signer, cap = 10n): Promise<number[]> {
  const size = await vault.size()
  const draft = vault.draft(0)
  for (let i = 0; i < n; i++) draft.addNode(0, limits(cap), key.authority, stopHashOf(vault, 0, newSecret()), size + i)
  await send(draft, root)
  return Array.from({ length: n }, (_, i) => size + i)
}

export async function reserveStream(chainLength = 64, treeHeight = 6, expiry = later()) {
  const draft = vault.draft(1)
  const chains = draft.reserveStream({ payee: SHOP, price: PRICE, expiry, chainLength, treeHeight })
  await send(draft, agent)
  return chains
}

export const requirements = (more: Partial<SellerRequirements> = {}): SellerRequirements => ({
  factory: env.factory,
  token: env.usd.address,
  payee: SHOP,
  price: PRICE,
  ...more,
})

/** `change`: what happens to the id of the reservation on its way to the seller. */
export async function startSession(buyer: Buyer, seller: Seller, change = (id: Hex) => id) {
  const { reservation, invitation } = await buyer.request()
  const session = await seller.accept(vault, { reservation: change(reservation), invitation })
  session.begin(await buyer.begin(session.reply))
  return session
}

before(async () => {
  env = await startEnvironment()
})

beforeEach(async () => {
  ;[root, agent] = [postQuantum(), postQuantum()]
  ;[emergencySecret, stopSecret] = [newSecret(), newSecret()]
  settings = {
    token: env.usd.address,
    emergencyAddress: EMERGENCY_ADDRESS,
    period: DAY,
    maxTerm: 7 * DAY,
    maxDepth: 8,
    pqOnly: false,
    cap: 100n * USD,
    expiry: env.chain.now + 365 * DAY,
    stopHash: rootStopHashOf(newSecret()),
    emergencyHash: emergencyHashOf(emergencySecret),
  }
  vault = await newVault(zeroHash)
  await send(vault.draft(0).addNode(0, limits(50n, 10n), agent.authority, stopHashOf(vault, 0, stopSecret)), root)
})
