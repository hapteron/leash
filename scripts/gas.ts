// Prints what every operation costs, as whole transactions on the local chain: real signatures, the rules of Prague with
// the least price for data of EIP-7623, and the gas of the precompiles as measured on X Layer.
import { zeroHash, type Address, type TransactionReceipt } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { startEnvironment } from '../devnet/environment.ts'
import {
  Algorithm,
  Group,
  Key,
  PaymentChecker,
  Vault,
  collectArgs,
  createPaymentPayload,
  emergencyHashOf,
  newSecret,
  rootStopHashOf,
  stopHashOf,
  walletKey,
  type Draft,
  type PaymentRequired,
  type Requirement,
  type Signer,
} from '../sdk/index.ts'

const USD = 1_000_000n
const SHOP: Address = '0x5409000000000000000000000000000000005409'
const env = await startEnvironment()
const later = () => env.chain.now + 86_400
const postQuantum = () => Key.generate(Algorithm.ML_DSA_65)
const emergencySecret = newSecret()
const settings = {
  token: env.usd.address,
  emergencyAddress: SHOP,
  period: 86400,
  maxTerm: 30 * 86400,
  maxDepth: 16,
  pqOnly: false,
  cap: 1000n * USD,
  expiry: env.chain.now + 365 * 86400,
  stopHash: rootStopHashOf(newSecret()),
  emergencyHash: emergencyHashOf(emergencySecret),
}
const rows: [string, bigint][] = []
const note = (what: string, { gasUsed }: TransactionReceipt) => void rows.push([what, gasUsed])
const lastReceipt = async () => {
  const { transactions } = await env.reader.getBlock()
  return env.reader.getTransactionReceipt({ hash: transactions[0] as `0x${string}` })
}

const root = postQuantum()
const somewhere = new Vault(env.factory, env.factory, env.reader, env.relayer) // accounts do not belong to one vault
await somewhere.createAccount(root.authority)
note('create the account of an ML-DSA-65 key, once for all vaults', await lastReceipt())
const vault = await Vault.create(env.factory, settings, root.authority, zeroHash, env.reader, env.relayer)
note('create a vault', await lastReceipt())
await env.usd.write.mint([SHOP, USD]) // so that the shop is not a new account
await env.usd.write.mint([vault.address, 1000n * USD])
note('record a deposit', await vault.recordDeposit())

const send = (draft: Draft, key: Signer) => vault.send(key, draft)
const keys: Signer[] = [root]
const stopSecret = newSecret()
const limits = (floor = 0n) => ({ cap: 100n * USD, floor, expiry: later() + 1e6 })
/** Nodes are numbered in the order in which they are added, so a number is also the position in `keys`. */
const addNode = async (parent: number, key: Signer, floor = 0n) => {
  await vault.createAccount(key.authority)
  const receipt = await send(
    vault.draft(0).addNode(parent, limits(floor), key.authority, stopHashOf(vault, parent, stopSecret)),
    root,
  )
  return { id: keys.push(key) - 1, receipt }
}
const pay = async (id: number, amount = 1n) => {
  await send(vault.draft(id).pay(SHOP, amount), keys[id]!) // the first payment of a day also starts its counters
  return send(vault.draft(id).pay(SHOP, amount), keys[id]!)
}

const first = postQuantum()
note('add a node whose account exists', (await addNode(0, first)).receipt)
for (let parent = 1; parent < 8; parent++) await addNode(parent, postQuantum())
for (const v of [1, 2, 4, 8]) note(`pay, ML-DSA-65, ${v} level${v > 1 ? 's' : ''} below the owner`, await pay(v))
note('pay inside a floor', await pay((await addNode(0, postQuantum(), 50n * USD)).id))
note('pay, SLH-DSA-128s', await pay((await addNode(0, Key.generate(Algorithm.SLH_DSA_SHA2_128S))).id))
const both = new Group(2, [postQuantum(), Key.generate(Algorithm.SLH_DSA_SHA2_128S)])
note('pay, ML-DSA-65 and SLH-DSA-128s both', await pay((await addNode(0, both)).id))
note(
  'pay, signed by a wallet (classical)',
  await pay((await addNode(0, walletKey(privateKeyToAccount(generatePrivateKey())))).id),
)
const wallet = await env.account()
await send(vault.draft(0).addNode(0, limits(), wallet.account.address, stopHashOf(vault, 0, stopSecret)), root)
const direct = keys.push(root) - 1 // no key is needed here, because the account of this node calls the vault itself
const own = new Vault(env.factory, vault.address, env.reader, wallet)
await own.call(own.draft(direct).pay(SHOP, 1n))
note('pay, called by the account of the node itself (classical)', await own.call(own.draft(direct).pay(SHOP, 1n)))
const ten = vault.draft(1)
for (let i = 0; i < 10; i++) ten.pay(SHOP, 1n)
note('ten payments in one request of one agent', await send(ten, keys[1]!))

// Fifty agents with one key, each with its own budget. Each pays once in one transaction.
const shared = postQuantum()
await vault.createAccount(shared.authority)
const agents: number[] = []
for (let n = 0; n < 5; n++) {
  const draft = vault.draft(0)
  for (let i = 0; i < 10; i++)
    (agents.push(keys.push(shared) - 1), draft.addNode(0, limits(), shared.authority, stopHashOf(vault, 0, stopSecret)))
  await send(draft, root)
}
const payTogether = (n: number) =>
  vault.sendAll(
    shared,
    agents.slice(0, n).map((id) => vault.draft(id).pay(SHOP, 1n)),
  )
await payTogether(50)
for (const n of [2, 10, 50]) {
  const outcomes = await payTogether(n)
  if (outcomes.some((o) => !o.receipt)) throw new Error('refused')
  const receipt = outcomes[0]!.receipt!
  note(
    `${n} agents with the same key pay, one signature (${(receipt.gasUsed / BigInt(n)).toLocaleString('en-US')} each)`,
    receipt,
  )
}

const oneTimeDraft = vault.draft(1)
const payment = oneTimeDraft.reserveOneTimePayment(SHOP, USD, later())
note('reserve a one-time payment (x402)', await send(oneTimeDraft, keys[1]!))
const accepted: Requirement = {
  scheme: 'exact',
  network: `eip155:${vault.chainId}`,
  amount: String(USD),
  asset: env.usd.address,
  payTo: SHOP,
  maxTimeoutSeconds: 86_400,
}
const required: PaymentRequired = { x402Version: 2, resource: { url: 'https://shop.example' }, accepts: [accepted] }
const hash = await env.usd.write.transferWithAuthorization(
  collectArgs(createPaymentPayload(required, accepted, vault.address, payment)),
)
note('the shop collects the one-time payment', await env.reader.waitForTransactionReceipt({ hash }))
note('release the collected payment', await vault.release(payment.id))

const streamDraft = vault.draft(1)
const t0 = performance.now()
const chains = streamDraft.reserveStream({ payee: SHOP, price: 1n, expiry: later(), chainLength: 64, treeHeight: 14 })
const t1 = performance.now()
note('reserve a stream of 1,048,576 units', await send(streamDraft, keys[1]!))
const checker = new PaymentChecker(chains)
checker.accept(chains.payment(chains.units, true))
note('claim all of it, with one link', await vault.claim(checker))
note('stop a node with its secret', await vault.stopWithSecret(1, stopSecret))
note('emergency withdrawal', await vault.emergencyWithdraw(emergencySecret))

for (const [what, gas] of rows) console.log(`| ${what} | ${gas.toLocaleString('en-US')} |`)
console.log(`\nComputing the hash chains of a million units took ${((t1 - t0) / 1000).toFixed(1)} s`)
