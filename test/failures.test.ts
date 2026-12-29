// What happens when a connection breaks, a node is behind, somebody else is faster, or one side is dishonest. In every case, what
// the SDK says has to be true, and nothing may be paid twice.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { inspect } from 'node:util'
import { Answer, Invitation, Source } from 'hapteron'
import {
  bytesToHex,
  createPublicClient,
  createWalletClient,
  custom,
  decodeFunctionData,
  encodeFunctionData,
  hexToBytes,
  http,
  keccak256,
  numberToHex,
  pad,
  parseTransaction,
  toFunctionSelector,
  zeroHash,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem'
import { RpcError } from '../devnet/chain.ts'
import { artifact } from '../devnet/environment.ts'
import {
  Algorithm,
  BatchSender,
  Buyer,
  Group,
  RefusedByVault,
  Seller,
  UnknownOutcome,
  Vault,
  canCollect,
  collectArgs,
  createPaymentPayload,
  forwarderAbi,
  forwarderOf,
  leashAbi,
  newSecret,
  placeFor,
  requestFromJson,
  requestToJson,
  signRequest,
  signersOf,
  stopHashOf,
  typedRequest,
  upToDate,
  type Outcome,
  type ForwardRequest,
  type Relayer,
  type SignedRequest,
  type Signer,
} from '../sdk/index.ts'
import {
  DAY,
  EMERGENCY_ADDRESS,
  PRICE,
  SHOP,
  USD,
  account,
  addAgents,
  agent,
  balance,
  classical,
  env,
  height,
  later,
  limits,
  newVault,
  postQuantum,
  requirements,
  reserveStream,
  root,
  settings,
  startSession,
  stopSecret,
  vault,
  walletWith,
  type Write,
} from './setup.ts'

type Rpc = { method: string; params?: unknown[] }

const receipts = (outcomes: Outcome[]) => BigInt(outcomes.filter((o) => o.receipt).length)
const unknown = (o: Outcome | undefined): SignedRequest => {
  assert.ok(o?.error instanceof UnknownOutcome, String(o?.refused ?? o?.error ?? 'there is a receipt'))
  return o.error.signed
}
const readerWith = (request: (r: Rpc) => Promise<unknown>, more: { experimental_blockTag?: 'pending' } = {}) =>
  createPublicClient({
    chain: env.relayer.chain,
    transport: custom({ request }, { retryCount: 0 }),
    pollingInterval: 5,
    ...more,
  }) as PublicClient
/** Whether this is a question to a contract with this function. */
const asks = ({ method, params = [] }: Rpc, signature: string) =>
  /^eth_(call|estimateGas)$/.test(method) && (params[0] as { data: Hex }).data.startsWith(toFunctionSelector(signature))

/** The connection breaks right after the node got the transaction. The chain carries it out when `arrive` is called. */
function interrupted() {
  let waiting: (() => Promise<unknown>) | undefined
  const writeContract = async (call: Write) => {
    waiting = async () => env.reader.waitForTransactionReceipt({ hash: await env.relayer.writeContract(call) })
    throw new Error('the connection is gone')
  }
  const arrive = async () => {
    const now = waiting
    waiting = undefined
    await now?.()
  }
  return { relayer: walletWith(writeContract), arrive }
}

const executeData = (...args: Write['args'] & unknown[]) =>
  encodeFunctionData({ abi: forwarderAbi, functionName: 'execute', args: args as never })
/** With an address for refunds, requests that are not valid are skipped. */
const batchData = (...signed: SignedRequest[]) =>
  encodeFunctionData({ abi: forwarderAbi, functionName: 'executeBatch', args: [signed.map(contentOf), EMERGENCY_ADDRESS] })
const contentOf = ({ request: { nonce: _, ...request }, signature }: SignedRequest) => ({ ...request, signature })

/** Somebody else sends this, and it succeeds. */
async function somebodyCalls(to: Address, data: Hex, value = 0n): Promise<Hex> {
  const hash = await (await env.account()).sendTransaction({ to, data, value, gas: 14_000_000n })
  assert.equal((await env.reader.waitForTransactionReceipt({ hash })).status, 'success')
  return hash
}

const relayData = (...calls: [Address, Hex][]): Hex =>
  encodeFunctionData({
    abi: artifact('Relay').abi,
    functionName: 'run',
    args: [calls.map(([to]) => to), calls.map(([, data]) => data)],
  })

/** Somebody else makes these calls in one transaction, through a contract. */
const throughContract = async (...calls: [Address, Hex][]) => somebodyCalls(await env.deploy('Relay'), relayData(...calls))

/** Somebody else makes this call from inside of a request of their own. Then the forwarder is called first, as usual. */
async function insideOfRequest(to: Address, data: Hex): Promise<Hex> {
  const [key, relay] = [classical(), await env.deploy('Relay')]
  const request = {
    from: account(key),
    to: relay,
    value: 0n,
    gas: 9_000_000n,
    nonce: 0n,
    deadline: later(),
    data: relayData([to, data]),
  }
  const signature = await signRequest(signersOf(vault), key, typedRequest(vault.chainId, forwarderOf(vault), request))
  return somebodyCalls(forwarderOf(vault), executeData(contentOf({ request, signature } as SignedRequest)))
}

/** Somebody else sends a batch with a request that is skipped, and makes this call when the value of that request is given back. */
async function whenGivenBack(to: Address, data: Hex): Promise<Hex> {
  const relay = await env.deploy('Relay')
  await somebodyCalls(relay, encodeFunctionData({ abi: artifact('Relay').abi, functionName: 'runWhenPaid', args: [to, data] }))
  const [request] = decodeFunctionData({ abi: forwarderAbi, data }).args as unknown as [ReturnType<typeof contentOf>]
  const batch = [[{ ...request, value: 1n }], relay] as const
  return somebodyCalls(to, encodeFunctionData({ abi: forwarderAbi, functionName: 'executeBatch', args: batch }), 1n)
}

// ---------------------------------------------------------------- requests

test('two equal payments at the same time are two payments', async () => {
  const other = new Vault(env.factory, vault.address, env.reader, await env.account())
  const before = await balance(SHOP)
  await Promise.all([vault, other].map((v) => v.send(agent, v.draft(1).pay(SHOP, USD))))
  assert.equal((await balance(SHOP)) - before, 2n * USD)
})

test('the same payment from two vaults with one key', async () => {
  const second = await newVault(pad('0x02'))
  await second.send(root, second.draft(0).addNode(0, limits(50n), agent.authority, stopHashOf(second, 0, newSecret())))
  const own = new Vault(env.factory, second.address, env.reader, await env.account())
  const before = await balance(SHOP)
  await Promise.all([vault, own].map((v) => v.send(agent, v.draft(1).pay(SHOP, USD))))
  assert.equal((await balance(SHOP)) - before, 2n * USD)
})

test('the same draft given twice is paid twice', async () => {
  const before = await balance(SHOP)
  const draft = vault.draft(1).pay(SHOP, 1n)
  assert.equal(receipts(await vault.sendAll(agent, [draft, draft])), 2n)
  const sender = new BatchSender(vault, agent)
  await Promise.all([sender.send(draft), sender.send(draft)])
  await sender.send(draft)
  assert.equal((await balance(SHOP)) - before, 5n)
})

test('after a broken connection, submitting the same request again finds out what happened', async () => {
  const { relayer, arrive } = interrupted()
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  const before = await balance(SHOP)
  const signed = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0])
  const stored = requestToJson(signed)
  assert.deepEqual(requestFromJson(stored), signed)
  await arrive()
  const [found] = await own.submit(requestFromJson(stored))
  assert.ok(found!.receipt)
  assert.equal((await balance(SHOP)) - before, USD)

  // If it never arrived, it is carried out now.
  await assert.rejects(own.send(agent, own.draft(1).pay(SHOP, USD)), (e) => {
    assert.ok(e instanceof UnknownOutcome)
    return true
  })
  const lost = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0])
  await vault.resume({ signed: lost, position: 0 })
  assert.equal((await balance(SHOP)) - before, 2n * USD)
})

test('a request that is in doubt can be replaced', async () => {
  const { relayer, arrive } = interrupted()
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  const before = await balance(SHOP)
  const { nonce } = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0]).request
  const other = await vault.sign(agent, vault.draft(1).pay(SHOP, 2n * USD), { nonce })
  await arrive()
  for (let i = 0; i < 60; i++) await env.chain.wait(1)
  assert.deepEqual(await vault.submit(other), [{ refused: 'NonceUsed' }])
  await assert.rejects(
    vault.send(agent, vault.draft(1).pay(SHOP, 2n * USD), { nonce }),
    (e) => e instanceof RefusedByVault && e.message === 'NonceUsed',
  )
  assert.equal((await balance(SHOP)) - before, USD)

  // The other way around, the first one did not arrive in time.
  const late = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0])
  await vault.send(agent, vault.draft(1).pay(SHOP, 2n * USD), { nonce: late.request.nonce })
  assert.deepEqual(await vault.submit(late), [{ refused: 'NonceUsed' }])
  assert.equal((await balance(SHOP)) - before, 3n * USD)
})

test('a request that is carried out while this program looks for the reason was not refused', async () => {
  const { relayer, arrive } = interrupted()
  const reader = readerWith(async (question) => {
    const answer = await env.chain.request(question.method, question.params ?? [])
    if (asks(question, 'nonces(address)')) await arrive() // the next block comes between two questions
    return answer
  })
  const own = new Vault(env.factory, vault.address, reader, relayer)
  const before = await balance(SHOP)
  assert.ok((await own.sendAll(agent, [own.draft(1).pay(SHOP, 30n * USD)]))[0]!.receipt)
  assert.equal((await balance(SHOP)) - before, 30n * USD)
})

test('a transaction that failed does not make a request harmless', async () => {
  // One minute before midnight, somebody else with the same budget is faster.
  await env.chain.wait(DAY - (env.chain.now % DAY) - 60)
  const other = postQuantum()
  await vault.send(agent, vault.draft(1).addNode(1, limits(40n), other.authority, stopHashOf(vault, 1, newSecret()), 2))
  const faster = new Vault(env.factory, vault.address, env.reader, await env.account())
  const writeContract = async (call: Write) => {
    await faster.send(other, faster.draft(2).pay(EMERGENCY_ADDRESS, 35n * USD))
    return env.relayer.writeContract(call)
  }
  const own = new Vault(env.factory, vault.address, env.reader, walletWith(writeContract))
  const before = await balance(SHOP)
  const signed = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, 20n * USD)]))[0])
  assert.equal((await balance(SHOP)) - before, 0n)
  // The transaction was public. A new day begins, and the shop sends the same request again.
  unknown((await vault.submit(signed))[0])
  await env.chain.wait(61)
  const shop = new Vault(env.factory, vault.address, env.reader, await env.account())
  assert.ok((await shop.submit(signed))[0]!.receipt)
  assert.equal((await balance(SHOP)) - before, 20n * USD)
})

test('after its deadline, a request can no longer be carried out', async () => {
  const { relayer } = interrupted()
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  const signed = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0])
  await env.chain.wait(601)
  assert.deepEqual(await vault.submit(signed), [{ refused: 'Expired' }])
})

test('an error of the node is not a refusal of the vault', async () => {
  const execute = toFunctionSelector('execute((address,address,uint256,uint256,uint48,bytes,bytes))')
  let broken = (data: Hex) => data.startsWith(execute)
  const reader = readerWith(({ method, params = [] }) => {
    if (/^eth_(call|estimateGas)$/.test(method) && broken((params[0] as { data: Hex }).data))
      return Promise.reject(new RpcError(-32603, 'Internal error'))
    return env.chain.request(method, params)
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  const [outcome] = await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)])
  assert.match(String(outcome!.error), /Internal error/)
  assert.ok(!(outcome!.error instanceof UnknownOutcome), 'nothing was sent')
  const signed = await own.sign(agent, own.draft(1).pay(SHOP, USD))
  broken = () => true
  await assert.rejects(own.refusal(signed), /Internal error/)
  const asked = {
    scheme: 'exact',
    network: `eip155:${vault.chainId}`,
    amount: '1',
    asset: env.usd.address,
    payTo: SHOP,
    maxTimeoutSeconds: 60,
  }
  const payment = vault.draft(1).reserveOneTimePayment(SHOP, 1n, later())
  const payload = createPaymentPayload({ x402Version: 2, resource: { url: '' }, accepts: [asked] }, asked, vault.address, payment)
  await assert.rejects(canCollect(reader, payload, asked), /Internal error/)
})

test('a node that is one block behind', async () => {
  let old: bigint | undefined
  const reader = readerWith(async (question) => {
    if (!asks(question, 'nonces(address)') || old === undefined) return env.chain.request(question.method, question.params ?? [])
    const behind = numberToHex(old, { size: 32 })
    old = undefined
    return behind
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  const before = await balance(SHOP)
  const nonce = await vault.nonceOf(account(agent))
  await own.send(agent, own.draft(1).pay(SHOP, USD))
  old = nonce
  await own.send(agent, own.draft(1).pay(SHOP, USD))
  assert.equal((await balance(SHOP)) - before, 2n * USD)
})

test('a node that does not know the last transaction yet', async () => {
  const asked = new Set<unknown>()
  const reader = readerWith(async ({ method, params = [] }) => {
    if (method !== 'eth_getTransactionByHash' || asked.has(params[0])) return env.chain.request(method, params)
    asked.add(params[0])
    return null
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  assert.ok(await own.send(agent, own.draft(1).pay(SHOP, 1n)))
  assert.ok(await own.stopWithSecret(1, stopSecret))
})

/**
 * Behind one address: one node that is up to date, and one that gets each block later. Two of three questions go to that one, but
 * receipts come at once. Blocks are made all the time, as on X Layer.
 */
async function severalNodes(t: TestContext, more = {}) {
  const milliseconds = 400
  await new Promise((done) => setTimeout(done, milliseconds)) // everything that is there now is known to both
  const blocks = setInterval(() => void env.chain.wait(0), 20)
  t.after(() => clearInterval(blocks))
  let asked = 0
  const request = async ({ method, params = [] }: Rpc) => {
    const isAtOnce = method === 'eth_sendRawTransaction' || method === 'eth_getTransactionReceipt'
    return env.chain.request(method, params, isAtOnce || asked++ % 3 === 0 ? 0 : milliseconds)
  }
  const { account, chain } = env.relayer
  return [
    readerWith(request, more),
    createWalletClient({ account, chain, transport: custom({ request }, { retryCount: 0 }) }),
  ] as const
}

test('several nodes behind one address, and one gets each block later', async (t) => {
  const own = new Vault(env.factory, vault.address, ...(await severalNodes(t)))
  const before = await balance(SHOP)
  for (let i = 0; i < 8; i++) await own.send(agent, own.draft(1).pay(SHOP, USD))
  assert.equal((await balance(SHOP)) - before, 8n * USD)
  // What was just made is there, and can be used at once.
  const [key, id] = [postQuantum(), await own.size()]
  await own.send(agent, own.draft(1).addNode(1, limits(9n), key.authority, stopHashOf(own, 1, newSecret())))
  assert.equal(await own.size(), id + 1)
  assert.equal((await own.tree()).nodes.length, id + 1)
  const draft = own.draft(id)
  const chains = draft.reserveStream({ payee: SHOP, price: PRICE, expiry: later(), chainLength: 64, treeHeight: 6 })
  await own.send(key, draft)
  const shop = postQuantum()
  const seller = new Seller(shop, requirements())
  assert.ok(await seller.accept(own, await new Buyer(own, key, shop.authority, chains).request()))
  // Payments that the vault refuses are refused as before.
  await assert.rejects(own.send(key, own.draft(id).pay(SHOP, 10n * USD)), (e) => e instanceof RefusedByVault)
  assert.equal((await balance(SHOP)) - before, 8n * USD)
})

test('a relayer whose node does not know its last transaction yet', async () => {
  const { account, chain } = env.relayer
  const request = ({ method, params = [] }: Rpc) =>
    env.chain.request(method, params, method === 'eth_getTransactionCount' ? 400 : 0)
  const relayer = createWalletClient({ account, chain, transport: custom({ request }, { retryCount: 0 }) })
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  const before = await balance(SHOP)
  for (let i = 0; i < 3; i++) await own.send(agent, own.draft(1).pay(SHOP, USD))
  assert.equal((await balance(SHOP)) - before, 3n * USD)
})

/** A relayer behind a node of its own. `send` is what this node does with a transaction. */
const relayerWith = (send: (raw: Hex) => Promise<unknown>) =>
  createWalletClient({
    account: env.relayer.account,
    chain: env.relayer.chain,
    transport: custom(
      {
        request: ({ method, params = [] }: Rpc) =>
          method === 'eth_sendRawTransaction' ? send(params[0] as Hex) : env.chain.request(method, params),
      },
      { retryCount: 0 },
    ),
  })
/** Another program sends something with the same relayer. */
const anotherTransaction = () => env.relayer.sendTransaction({ to: env.relayer.account.address, value: 0n })

test('another program with the same relayer takes the number of a transaction', async () => {
  const before = await balance(SHOP)
  let taken = 0
  const relayer = relayerWith(async (raw) => {
    if (taken++ < 3) await anotherTransaction()
    return env.chain.request('eth_sendRawTransaction', [raw])
  })
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  const receipt = await own.send(agent, own.draft(1).pay(SHOP, USD))
  assert.equal(receipt.status, 'success')
  assert.equal(taken, 4)
  assert.equal((await balance(SHOP)) - before, USD)

  // What the relayer does itself, and not with a signed request, is not repeated.
  const [direct, node] = [limits(10n), await vault.size()]
  const { address } = env.relayer.account
  await vault.send(root, vault.draft(0).addNode(0, direct, address, stopHashOf(vault, 0, newSecret()), node))
  taken = 2
  await assert.rejects(own.call(own.draft(node).pay(SHOP, USD)), /nonce too low/)
  assert.equal(taken, 3)
  assert.equal((await balance(SHOP)) - before, USD)
  await own.call(own.draft(node).pay(SHOP, USD))
  assert.equal((await balance(SHOP)) - before, 2n * USD)
})

test('a node drops a transaction without a word', async () => {
  const sent: Hex[] = []
  const arrive = (raw: Hex) => env.chain.request('eth_sendRawTransaction', [raw])
  // Another program was faster at another node, and has used the number.
  const beaten = relayerWith(async (raw) => {
    sent.push(raw)
    if (sent.length > 2) return arrive(raw)
    await anotherTransaction()
    return keccak256(raw)
  })
  const own = new Vault(env.factory, vault.address, env.reader, beaten)
  const receipt = await own.recordDeposit()
  assert.equal(receipt.transactionHash, keccak256(sent[2]!))
  assert.equal(new Set(sent.map((raw) => parseTransaction(raw).nonce)).size, 3)

  // What the relayer does itself, and not with a signed request, is not repeated.
  const node = await vault.size()
  const { address } = env.relayer.account
  await vault.send(root, vault.draft(0).addNode(0, limits(10n), address, stopHashOf(vault, 0, newSecret()), node))
  sent.length = 0
  const before = await balance(SHOP)
  await assert.rejects(own.call(own.draft(node).pay(SHOP, USD)), /it was not carried out/)
  assert.deepEqual([sent.length, (await balance(SHOP)) - before], [1, 0n])

  // Nobody has used the number. The same transaction is sent again, also if a node says that it has it.
  sent.length = 0
  const forgetful = relayerWith(async (raw) => {
    sent.push(raw)
    if (sent.length === 2) throw new Error('already known')
    return sent.length < 4 ? keccak256(raw) : arrive(raw)
  })
  const other = await new Vault(env.factory, vault.address, env.reader, forgetful).recordDeposit()
  assert.deepEqual([new Set(sent).size, sent.length], [1, 4])
  assert.equal(other.transactionHash, keccak256(sent[0]!))
})

test('the node with the receipt is behind the one that counts the transactions', async () => {
  const node = await vault.size()
  const { address } = env.relayer.account
  await vault.send(root, vault.draft(0).addNode(0, limits(10n), address, stopHashOf(vault, 0, newSecret()), node))
  let asked = 0
  const reader = readerWith(({ method, params = [] }) =>
    method === 'eth_getTransactionReceipt' && asked++ < 5 ? Promise.resolve(null) : env.chain.request(method, params),
  )
  const before = await balance(SHOP)
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  assert.equal((await own.call(own.draft(node).pay(SHOP, USD))).status, 'success')
  assert.equal(asked, 6)
  assert.equal((await balance(SHOP)) - before, USD)
})

test('the connection is gone while a transaction is on its way', async () => {
  let broken = 0
  const reader = readerWith(({ method, params = [] }) => {
    if (method === 'eth_getTransactionReceipt' && broken++ < 20) return Promise.reject(new Error('the connection is gone'))
    return env.chain.request(method, params)
  })
  const before = await balance(SHOP)
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  assert.equal((await own.send(agent, own.draft(1).pay(SHOP, USD))).status, 'success')
  assert.ok(broken > 20)
  assert.equal((await balance(SHOP)) - before, USD)
  broken = 0
  assert.equal((await own.recordDeposit()).status, 'success') // here, there is no signed request that could be looked up
  assert.ok(broken > 20)
})

test('another transaction of the same relayer is waiting', async () => {
  let tries = 0
  const relayer = relayerWith(async (raw) => {
    if (++tries < 3) throw new RpcError(-32000, 'replacement transaction underpriced')
    return env.chain.request('eth_sendRawTransaction', [raw])
  })
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  // First without a signed request, because that would be tried again as a whole.
  assert.equal((await own.recordDeposit()).status, 'success')
  assert.equal(tries, 3)
  tries = 0
  const before = await balance(SHOP)
  await own.send(agent, own.draft(1).pay(SHOP, USD))
  assert.equal(tries, 3)
  assert.equal((await balance(SHOP)) - before, USD)
})

test('a transaction arrives, but the answer to it is lost, or somebody on the way sends it twice', async () => {
  const arrive = (raw: Hex) => env.chain.request('eth_sendRawTransaction', [raw])
  const problems = {
    lost: () => Promise.reject(new Error('the connection is gone')),
    known: () => Promise.reject(new RpcError(-32000, 'already known')),
    twice: arrive, // nonce too low
  }
  for (const [name, problem] of Object.entries(problems)) {
    const sent: Hex[] = []
    const relayer = relayerWith(async (raw) => {
      sent.push(raw)
      await arrive(raw)
      return problem(raw)
    })
    const own = new Vault(env.factory, vault.address, env.reader, relayer)
    const receipt = await own.recordDeposit()
    assert.deepEqual(
      sent.map((raw) => keccak256(raw)),
      [receipt.transactionHash],
      name,
    )
    const before = await balance(SHOP)
    assert.equal((await own.send(agent, own.draft(1).pay(SHOP, USD))).status, 'success')
    assert.equal(sent.length, 2, name)
    assert.equal((await balance(SHOP)) - before, USD)
  }
  // If the node has refused it, there is nothing to look for.
  const poor = relayerWith(() => Promise.reject(new RpcError(-32000, 'insufficient funds for gas * price + value')))
  const begin = performance.now()
  await assert.rejects(new Vault(env.factory, vault.address, env.reader, poor).recordDeposit(), /insufficient funds/)
  assert.ok(performance.now() - begin < 300)
})

test('another program with the same key takes the number of a request, again and again', async () => {
  let taken = 0
  const reader = readerWith(async (question) => {
    const answer = await env.chain.request(question.method, question.params ?? [])
    // Just after this program has asked for the next number, the other one uses it.
    if (asks(question, 'nonces(address)') && taken < 9) {
      taken++
      await vault.send(agent, vault.draft(1).pay(SHOP, 1n))
    }
    return answer
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  const before = await balance(SHOP)
  await own.send(agent, own.draft(1).pay(SHOP, USD))
  assert.equal(taken, 9)
  assert.equal((await balance(SHOP)) - before, USD + 9n)
})

test('a program can see the reason of a refusal, and what may still happen', async () => {
  await assert.rejects(vault.send(agent, vault.draft(1).pay(SHOP, 51n * USD)), (e: unknown) => {
    assert.ok(e instanceof RefusedByVault)
    assert.deepEqual([e.name, e.reason, e.message], ['RefusedByVault', 'OverCap', 'OverCap 1'])
    return inspect(e).length < 3000
  })
  // Others may have this request already, so its outcome is not certain. The reason is the same.
  const [node] = (await addAgents(1, agent)) as [number]
  const signed = await vault.sign(agent, vault.draft(node).pay(SHOP, 9n * USD))
  await vault.send(root, vault.draft(0).stopNode(node))
  const { error } = (await vault.submit(signed))[0]!
  assert.ok(error instanceof UnknownOutcome)
  assert.deepEqual([error.name, error.reason], ['UnknownOutcome', 'NotActive'])
  assert.ok(inspect(error).length < 3000)
})

test('errors do not contain the address of the node, in which there can be a secret', async (t) => {
  // A node behind HTTP that does not take transactions.
  const node = createServer(async (question, answer) => {
    const { id, method, params } = JSON.parse(Buffer.concat(await question.toArray()).toString()) as Rpc & { id: number }
    if (method === 'eth_sendRawTransaction') return void answer.writeHead(502).end('bad gateway')
    const said = await env.chain.request(method, params ?? []).then(
      (result) => ({ result }),
      ({ code, message, data }: RpcError) => ({ error: { code, message, data } }),
    )
    answer.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id, ...said }))
  })
  await new Promise<void>((done) => node.listen(0, '127.0.0.1', done))
  t.after(() => node.close())
  const url = `http://127.0.0.1:${(node.address() as AddressInfo).port}/secret`
  const { account, chain } = env.relayer
  const transport = http(url, { retryCount: 0 })
  const reader = createPublicClient({ chain, transport, pollingInterval: 1 })
  const own = new Vault(env.factory, vault.address, reader, createWalletClient({ account, chain, transport }))
  const outcomes = await own.sendAll(
    agent,
    Array.from({ length: 60 }, () => own.draft(1).pay(SHOP, 1n)),
  )
  for (const { error } of outcomes) {
    assert.ok(error instanceof UnknownOutcome)
    assert.match(error.message, /HTTP request failed/)
    for (const said of [error.message, inspect(error)]) assert.ok(!said.includes('secret') && said.length < 3000, said)
  }

  // The token refuses this. The reason is the same alone and together with others.
  const wrong = () => vault.draft(1).pay(pad('0x', { size: 20 }), 1n)
  const [alone] = await vault.sendAll(agent, [wrong()])
  const [together] = await vault.sendAll(agent, [wrong(), vault.draft(1).pay(SHOP, 1n)])
  assert.deepEqual([alone!.refused, together!.refused], ['ERC20InvalidReceiver', 'ERC20InvalidReceiver'])
})

test('a request that is refused for now can be cancelled for certain', async () => {
  const before = await balance(SHOP)
  const signed = await vault.sign(agent, vault.draft(1).pay(SHOP, 30n * USD))
  await vault.send(root, vault.draft(0).setLimits(1, limits(20n)))
  const { error } = (await vault.submit(signed))[0]!
  assert.ok(error instanceof UnknownOutcome && error.reason === 'OverCap')
  await assert.rejects(vault.cancel(root, error), /another key has signed/)
  assert.equal(await vault.cancel(agent, error), undefined)
  // Now it is possible again, but nobody can carry it out any more.
  await vault.send(root, vault.draft(0).setLimits(1, limits(50n)))
  assert.equal((await vault.submit(signed))[0]!.refused, 'NonceUsed')
  assert.equal(await vault.cancel(agent, error), undefined, 'this can be repeated')
  assert.equal((await balance(SHOP)) - before, 0n)

  // If it was carried out before, this says so.
  const { relayer, arrive } = interrupted()
  const own = new Vault(
    env.factory,
    vault.address,
    readerWith(({ method, params = [] }) => env.chain.request(method, params)),
    relayer,
  )
  const lost = unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, 30n * USD)]))[0])
  await arrive()
  const receipt = await vault.cancel(agent, { signed: lost, position: 0 })
  assert.equal(receipt?.status, 'success')
  assert.equal((await balance(SHOP)) - before, 30n * USD)
})

test('the reason is that of the vault, also if something changes while this program looks for it', async () => {
  let changed = false
  const reader = readerWith(async (question) => {
    const answer = await env.chain.request(question.method, question.params ?? [])
    // The first question about the payment is without a limit for the gas, and the second one with it.
    if (!changed && asks(question, 'pay(uint32,address,uint80)')) {
      changed = true
      await vault.send(root, vault.draft(0).setLimits(1, limits(20n)))
    }
    return answer
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  assert.equal(await own.refusal(await vault.sign(agent, own.draft(1).pay(SHOP, 30n * USD))), 'OverCap 1')
  assert.ok(changed)
})

test('a reader and a relayer on different chains are an error', async () => {
  const elsewhere = createPublicClient({ chain: { ...env.relayer.chain, id: 1 }, transport: custom(env.reader) })
  assert.throws(() => new Vault(env.factory, vault.address, elsewhere, env.relayer), /different chains/)
  const nowhere = createPublicClient({ transport: custom(env.reader) })
  assert.throws(() => new Vault(env.factory, vault.address, nowhere), /which chain/)
})

test('several programs pay with the same key', async () => {
  const before = await balance(SHOP)
  // Each has a relayer of its own, and all of them ask for the next number at the same moment.
  const programs = await Promise.all(
    Array.from({ length: 6 }, async () => new Vault(env.factory, vault.address, env.reader, await env.account())),
  )
  const receipts = await Promise.all(programs.map((p) => p.send(agent, p.draft(1).pay(SHOP, USD))))
  assert.equal(new Set(receipts.map((r) => r.transactionHash)).size, 6)
  assert.equal((await balance(SHOP)) - before, 6n * USD)
})

test('after a transaction, a shop is not told that it can still collect the payment', async (t) => {
  const network = `eip155:${vault.chainId}`
  const asked = { scheme: 'exact', network, amount: '1000000', asset: env.usd.address, payTo: SHOP, maxTimeoutSeconds: 60 }
  const draft = vault.draft(1)
  const reserved = draft.reserveOneTimePayment(SHOP, USD, later())
  const payment = createPaymentPayload(
    { x402Version: 2, resource: { url: '' }, accepts: [asked] },
    asked,
    vault.address,
    reserved,
  )
  await vault.send(agent, draft)
  const shop = upToDate((await severalNodes(t, { experimental_blockTag: 'pending' }))[0])
  assert.equal(await canCollect(shop, payment, asked), true)
  const call = {
    address: env.usd.address,
    abi: env.usd.abi,
    functionName: 'transferWithAuthorization',
    args: collectArgs(payment),
  }
  await shop.waitForTransactionReceipt({ hash: await env.relayer.writeContract(call as never) })
  for (let i = 0; i < 6; i++) assert.equal(await canCollect(shop, payment, asked), false)
})

test('a node that never gets a block is not waited for without end', async (t) => {
  let isStuck = false
  const reader = readerWith(({ method, params = [] }) => env.chain.request(method, params, isStuck ? 1e9 : 0))
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  await own.send(agent, own.draft(1).pay(SHOP, USD))
  isStuck = true
  const now = performance.now.bind(performance)
  let shift = 0
  t.mock.method(performance, 'now', () => now() + shift)
  const answer = own.size().catch((e: unknown) => e)
  await new Promise((done) => setTimeout(done, 100))
  shift = 20_000
  assert.ok((await answer) instanceof Error)
})

test('a request that is refused by a node that is behind, and by no other', async () => {
  const execute = 'execute((address,address,uint256,uint256,uint48,bytes,bytes))'
  let refusals = 0
  const reader = readerWith((question) => {
    const { method, params = [] } = question
    // This node still has the state before the vault was there.
    if (asks(question, execute) && refusals++ < 3) return Promise.reject(new RpcError(3, 'execution reverted', '0x'))
    return env.chain.request(method, params)
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  const before = await balance(SHOP)
  assert.ok(await own.send(agent, own.draft(1).pay(SHOP, USD)))
  assert.equal(refusals, 4)
  refusals = -1e9
  const [outcome] = await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)])
  assert.ok(outcome!.error, 'this does not go on without end')
  assert.ok(!(outcome!.error instanceof UnknownOutcome), 'nothing was sent')
  assert.equal((await balance(SHOP)) - before, USD)
})

test('two equal calls of the account of a node, and a chain that sees them as one if they are the same', async () => {
  const { account } = await env.account()
  await vault.send(root, vault.draft(0).addNode(0, limits(5n), account.address, stopHashOf(vault, 0, newSecret()), 2))
  const known = new Set<Hex>()
  let behind = 0
  const request = async ({ method, params = [] }: Rpc) => {
    const answer =
      method === 'eth_sendRawTransaction' && known.has(keccak256(params[0] as Hex))
        ? undefined
        : env.chain.request(method, params)
    if (method === 'eth_getTransactionCount') return numberToHex(Number(await answer) - behind)
    if (method === 'eth_sendRawTransaction') known.add(keccak256(params[0] as Hex))
    return answer ?? keccak256(params[0] as Hex)
  }
  const transport = custom({ request }, { retryCount: 0 })
  const own = new Vault(
    env.factory,
    vault.address,
    readerWith(request),
    createWalletClient({ account, chain: env.relayer.chain, transport }),
  )
  const pay = () => own.call(own.draft(2).pay(SHOP, 100n))
  await pay()
  const before = await balance(SHOP)
  await pay()
  behind = 1 // now the node gives the number of the last transaction again
  await assert.rejects(pay())
  assert.equal((await balance(SHOP)) - before, 100n)
})

test('what somebody else does in the same transaction is not taken for the answer of the vault', async () => {
  const signed = await vault.sign(agent, [vault.draft(1).pay(SHOP, USD), vault.draft(1).pay(SHOP, 2n * USD)])
  const nothing = encodeFunctionData({ abi: leashAbi, functionName: 'stopNode', args: [0, 0] })
  const deposit = encodeFunctionData({ abi: leashAbi, functionName: 'recordDeposit' })
  // The vault skips the first call of this list, which looks as if it had skipped the first payment.
  const skips = encodeFunctionData({ abi: leashAbi, functionName: 'tryMulticall', args: [100_000n, [nothing, deposit]] })
  const before = await balance(SHOP)
  await throughContract([vault.address, skips], [forwarderOf(vault), executeData(contentOf(signed))])
  assert.equal((await balance(SHOP)) - before, 3n * USD)
  for (const outcome of await vault.submit(signed)) unknown(outcome)
  assert.equal(await vault.find(signed), undefined)
})

test('a payment is not made again if somebody else was faster', async () => {
  const directly = (to: Address, data: Hex) => somebodyCalls(to, data)
  const ways = {
    directly,
    throughContract: (to: Address, data: Hex) => throughContract([to, data]),
    insideOfRequest,
    whenGivenBack,
  }
  for (const [name, way] of Object.entries(ways)) {
    let taken = false
    const writeContract = async (call: Write) => {
      if (!taken) await way(forwarderOf(vault), executeData(...(call.args as unknown[])))
      taken = true
      return env.relayer.writeContract({ ...call, gas: 9_000_000n })
    }
    const sender = new BatchSender(new Vault(env.factory, vault.address, env.reader, walletWith(writeContract)), agent)
    const before = await balance(SHOP)
    const result = await sender.send(vault.draft(1).pay(SHOP, USD)).catch((e: unknown) => e)
    assert.equal((await balance(SHOP)) - before, USD, name)
    // Only what is sent in the usual way can be recognised for certain.
    if (name === 'directly') assert.ok((result as TransactionReceipt).transactionHash)
    else {
      assert.ok(result instanceof UnknownOutcome, `${name}: ${result}`)
      assert.match(result.transaction!, /^0x[0-9a-f]{64}$/)
      assert.ok(result.message.includes(`was used in transaction ${result.transaction}`), result.message)
    }
  }
})

test('a request with a signature that was written in another way is still the same', async () => {
  const group = new Group(2, [postQuantum(), postQuantum()])
  await vault.send(root, vault.draft(0).addNode(0, limits(5n), group.authority, stopHashOf(vault, 0, newSecret()), 2))
  const signed = await vault.sign(group, vault.draft(2).pay(SHOP, USD))
  const before = await balance(SHOP)
  const altered = { ...signed, signature: `${signed.signature}${'00'.repeat(32)}` as Hex }
  const hash = await somebodyCalls(forwarderOf(vault), executeData(contentOf(altered)))
  assert.equal((await vault.submit(signed))[0]!.receipt!.transactionHash, hash)
  assert.equal((await balance(SHOP)) - before, USD)
})

test('what somebody else puts in a batch is not reported as certain', async () => {
  const [one, two] = [
    await vault.sign(agent, vault.draft(1).pay(SHOP, USD)),
    await vault.sign(agent, vault.draft(1).pay(SHOP, 2n * USD)),
  ]
  const before = await balance(SHOP)
  await somebodyCalls(forwarderOf(vault), batchData(two, one))
  assert.equal(
    (await balance(SHOP)) - before,
    2n * USD,
    'both have the same number, so only the first in the batch was carried out',
  )
  for (const signed of [one, two]) {
    unknown((await vault.submit(signed))[0])
    assert.equal(await vault.find(signed), undefined)
  }
})

/** A request that no draft can make. */
async function signedBy(key: Signer, change: Partial<ForwardRequest>): Promise<SignedRequest> {
  const signed = await vault.sign(key, vault.draft(1))
  const request = { ...signed.request, ...change }
  const signature = await signRequest(signersOf(vault), key, typedRequest(vault.chainId, forwarderOf(vault), request))
  return { ...signed, request, signature }
}

test('requests whose outcome could not be told are not accepted from others', async () => {
  const pay = vault.draft(1).pay(SHOP, 1n).data
  const list = (...parts: Hex[]) => encodeFunctionData({ abi: leashAbi, functionName: 'tryMulticall', args: [1_000_000n, parts] })
  const together = encodeFunctionData({ abi: leashAbi, functionName: 'multicall', args: [[pay, list(pay, pay)]] })
  for (const data of [together, list(pay, together), list(pay, list(pay, pay))]) {
    await assert.rejects(vault.submit(await signedBy(agent, { data, gas: 9_000_000n })), /a list inside of another list/)
  }
  await assert.rejects(vault.submit(await signedBy(agent, { value: 1n })), /no value/)
})

test('a request with too little gas is refused before the relayer pays for anything', async () => {
  const draft = vault.draft(0).addNode(0, limits(1n), postQuantum().authority, stopHashOf(vault, 0, newSecret()))
  const signed = {
    ...(await signedBy(root, { data: draft.data, gas: 100_000n })),
    authorities: draft.authorities.map((a) => bytesToHex(a)),
  }
  const before = await height()
  assert.equal(await vault.refusal(signed), 'TooLittleGas')
  unknown((await vault.submit(signed))[0])
  assert.equal(await height(), before)
})

test('a stranger cannot make a relayer search in the whole chain', async () => {
  const signed = await vault.sign(agent, vault.draft(1).pay(SHOP, 1n))
  await vault.send(agent, vault.draft(1).pay(SHOP, 2n))
  let searches = 0
  const reader = readerWith(async ({ method, params = [] }) => {
    if (method === 'eth_getLogs') return ++searches && []
    const far = numberToHex(50_000_000)
    const answer = await env.chain.request(
      method,
      params.map((p) => (p === far ? 'latest' : p)),
    )
    return method === 'eth_getBlockByNumber' ? { ...(answer as object), number: far } : answer
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  unknown((await own.submit({ ...signed, since: 0n }))[0])
  assert.ok(searches > 0 && searches < 200, `${searches} searches`)
})

test('payments of several keys with the same relayer wait for each other', async () => {
  const other = postQuantum()
  const [a] = (await addAgents(1, other)) as [number]
  const before = await balance(SHOP)
  await Promise.all([
    vault.send(agent, vault.draft(1).pay(SHOP, 1n)),
    vault.send(other, vault.draft(a).pay(SHOP, 2n)),
    vault.send(root, vault.draft(0).pay(SHOP, 4n)),
  ])
  assert.equal((await balance(SHOP)) - before, 7n)
})

/** A vault whose relayer cancels its first transaction, for example in a wallet, or sends something else with the same number. */
function withCancelledTransaction(): Vault {
  const { account: owner, chain } = env.relayer
  let held: { hash: Hex; raw: Hex; by: Hex } | undefined
  const request = async ({ method, params = [] }: Rpc): Promise<unknown> => {
    if (method === 'eth_sendRawTransaction' && !held) {
      const raw = params[0] as Hex
      held = { raw, hash: keccak256(raw), by: await env.relayer.sendTransaction({ to: owner.address, value: 0n }) }
      return held.hash
    }
    const nonce = held && numberToHex(parseTransaction(held.raw).nonce!)
    if (held && params[0] === held.hash) {
      if (method === 'eth_getTransactionReceipt') return null
      const { to, data } = parseTransaction(held.raw)
      const nothing = {
        blockHash: null,
        blockNumber: null,
        transactionIndex: null,
        gas: '0x0',
        gasPrice: '0x0',
        value: '0x0',
        r: '0x0',
        s: '0x0',
        v: '0x0',
      }
      return { ...nothing, hash: held.hash, type: '0x2', from: owner.address.toLowerCase(), to, input: data, nonce }
    }
    const answer = await env.chain.request(method, params)
    if (method !== 'eth_getBlockByNumber' || !params[1]) return answer
    const block = answer as { transactions: Hex[] }
    const full = block.transactions.map(async (hash) => {
      const t = (await env.chain.request('eth_getTransactionByHash', [hash])) as object
      return hash === held?.by ? { ...t, nonce } : t
    })
    return { ...block, transactions: await Promise.all(full) }
  }
  const transport = custom({ request }, { retryCount: 0 })
  return new Vault(env.factory, vault.address, readerWith(request), createWalletClient({ account: owner, chain, transport }))
}

test('a transaction that was replaced by another one of the same relayer has carried out nothing, and is sent again', async () => {
  const before = await balance(SHOP)
  const own = withCancelledTransaction()
  assert.ok((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0]!.receipt)
  assert.equal((await balance(SHOP)) - before, USD)
  // The same holds without a signed request, if it does no harm to do it twice.
  assert.equal((await withCancelledTransaction().stopWithSecret(1, stopSecret)).status, 'success')
  assert.equal((await vault.node(1)).status.stopped, true)
})

test('a relayer cannot say that something happened that did not', async () => {
  const other = await somebodyCalls(vault.address, encodeFunctionData({ abi: leashAbi, functionName: 'recordDeposit' })).catch(
    () => undefined,
  )
  const { transactionHash } = await vault.send(root, vault.draft(0).pay(SHOP, 1n))
  for (const hash of [other, transactionHash]) {
    if (!hash) continue
    const own = new Vault(
      env.factory,
      vault.address,
      env.reader,
      walletWith(async () => hash),
    )
    unknown((await own.sendAll(agent, [own.draft(1).pay(SHOP, USD)]))[0])
    await assert.rejects(own.stopWithSecret(1, stopSecret), /does not make this call/)
  }
  // Here it sends the payment through a contract, together with something that the vault skips.
  const nothing = encodeFunctionData({ abi: leashAbi, functionName: 'stopNode', args: [0, 0] })
  const deposit = encodeFunctionData({ abi: leashAbi, functionName: 'recordDeposit' })
  const skips = encodeFunctionData({ abi: leashAbi, functionName: 'tryMulticall', args: [100_000n, [nothing, deposit]] })
  const writeContract = async (call: Write) =>
    throughContract([vault.address, skips], [forwarderOf(vault), executeData(...(call.args as unknown[]))])
  const own = new Vault(env.factory, vault.address, env.reader, walletWith(writeContract))
  const before = await balance(SHOP)
  for (const outcome of await own.sendAll(agent, [own.draft(1).pay(SHOP, 1n), own.draft(1).pay(SHOP, 2n)])) unknown(outcome)
  assert.equal((await balance(SHOP)) - before, 3n)
})

test('after a batch, everybody learns what happened to their own draft', async () => {
  const { relayer, arrive } = interrupted()
  const own = new Vault(env.factory, vault.address, env.reader, relayer)
  const sender = new BatchSender(own, agent)
  const before = await balance(SHOP)
  const drafts = [51n * USD, USD, 2n * USD].map((amount) => own.draft(1).pay(SHOP, amount))
  const errors = await Promise.all(drafts.map((d) => sender.send(d).catch((e: unknown) => e as UnknownOutcome)))
  await arrive()
  const found = await Promise.all((errors as UnknownOutcome[]).map((e) => vault.resume(e).catch((x: Error) => x)))
  assert.ok(found[0] instanceof RefusedByVault && found[0].message === 'OverCap')
  await assert.rejects(vault.resume({ signed: (errors[0] as UnknownOutcome).signed, position: 3 }), /no such draft/)
  assert.ok(!(found[1] instanceof Error) && !(found[2] instanceof Error))
  assert.equal((await balance(SHOP)) - before, 3n * USD)
})

test('drafts are carried out in the order in which they were given', async () => {
  const [small, large] = [vault.draft(0).pay(SHOP, 1n), vault.draft(0)]
  for (let i = 0; i < 120; i++) large.pay(SHOP, 1n)
  // One request for both would need too much gas, whatever random number is added to it, and that is said before it is sent.
  assert.equal(await vault.refusal(await vault.sign(root, [large, small])), 'TooLittleGas')
  const { free } = (await vault.tree()).funds
  const outcomes = await vault.sendAll(root, [small, large, vault.draft(0).withdraw(EMERGENCY_ADDRESS, free - 121n)])
  assert.equal(receipts(outcomes), 3n)
})

test('a request for another vault', async () => {
  const other = await newVault(pad('0x03'))
  const signed = await other.sign(root, [other.draft(0).pay(SHOP, 1n), other.draft(0).pay(SHOP, 2n)])
  await assert.rejects(vault.submit(signed), /for another vault/)
  await assert.rejects(vault.refusal(signed), /for another vault/)
  await assert.rejects(vault.sign(root, other.draft(0)), /one vault/)
  await assert.rejects(vault.call(other.draft(0)), /for another vault/)
})

test('what the vault refuses costs nothing, also if it names a new key', async () => {
  const before = await height()
  const draft = (node: number) =>
    vault.draft(node).addNode(0, limits(1n), postQuantum().authority, stopHashOf(vault, 0, newSecret()))
  await assert.rejects(vault.send(agent, draft(1)), /NotAbove/)
  await assert.rejects(vault.call(draft(0)), /OtherAuthority/)
  assert.equal(await height(), before)
  // An answer before the account of the new key exists. In a vault for post-quantum keys only, this makes a difference.
  const strict = await Vault.create(env.factory, { ...settings, pqOnly: true }, root.authority, zeroHash, env.reader, env.relayer)
  assert.equal(
    await strict.refusal(await strict.sign(root, strict.draft(0).addNode(0, limits(1n), postQuantum().authority, zeroHash))),
    undefined,
  )
  await strict.send(root, strict.draft(0).addNode(0, limits(1n), postQuantum().authority, zeroHash))
  assert.equal(await strict.size(), 2)
  const last = await height()
  const mixed = strict
    .draft(0)
    .addNode(0, limits(1n), postQuantum().authority, zeroHash)
    .addNode(0, limits(1n), classical().authority, zeroHash)
  await assert.rejects(strict.send(root, mixed), (e) => e instanceof RefusedByVault && e.message === 'PostQuantumOnly')
  await assert.rejects(strict.stopWithSecret(1, newSecret()), (e) => e instanceof RefusedByVault && e.message === 'BadSecret')
  assert.equal(await height(), last)
})

test('a relayer pays only for accounts that a request names', async () => {
  const signed = await vault.sign(agent, vault.draft(1).pay(SHOP, 1n))
  const more = { ...signed, authorities: Array.from({ length: 3 }, () => bytesToHex(postQuantum().authority)) }
  const before = await height()
  assert.ok((await vault.submit(more))[0]!.receipt)
  assert.equal((await height()) - before, 1n)
})

// ---------------------------------------------------------------- streams

test('one payment counts once, however the buyer writes the id', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const seller = new Seller(shop, requirements())
  let got = 0
  for (const change of [(id: Hex) => id, (id: Hex) => `0x${id.slice(2).toUpperCase()}` as Hex]) {
    const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 4 })
    const session = await startSession(buyer, seller, change).catch(() => undefined)
    if (!session) continue // the seller said that it has delivered everything
    session.receive(buyer.pay()!)
    while ((await session.deliver('goods')).length) got++
  }
  assert.equal(got, 4)
  assert.equal(seller.records().length, 1)
})

test('a seller whose node does not have the reservation yet', async () => {
  const chains = await reserveStream()
  const before = numberToHex((await height()) - 1n)
  let late = 2
  const reader = readerWith((question) => {
    const { method, params = [] } = question
    return env.chain.request(method, asks(question, 'reservation(bytes32)') && late-- > 0 ? [params[0], before] : params)
  })
  const own = new Vault(env.factory, vault.address, reader, env.relayer)
  const shop = postQuantum()
  const seller = new Seller(shop, requirements())
  const request = await new Buyer(vault, agent, shop.authority, chains).request()
  assert.ok(await seller.accept(own, request))
  assert.ok(late <= 0)
  await assert.rejects(seller.accept(own, { ...request, reservation: zeroHash }), /there is no such stream/)
})

test('a stream with one chain', async () => {
  const shop = postQuantum()
  const buyer = new Buyer(vault, agent, shop.authority, await reserveStream(64, 0))
  const session = await startSession(buyer, new Seller(shop, requirements()))
  session.receive(buyer.pay()!)
  assert.equal(session.paid, 1)
})

test('what was claimed counts as delivered, also with an old record', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  let seller = new Seller(shop, requirements())
  const buyer = new Buyer(vault, agent, shop.authority, chains)
  const session = await startSession(buyer, seller)
  let records = ''
  for (let i = 0; i < 6; i++) {
    session.receive(buyer.pay()!)
    for (const frame of await session.deliver('goods')) buyer.receive(frame)
    records ||= JSON.stringify(seller.records())
  }
  await seller.claim(vault, chains.id)
  // The seller crashes, and starts again with the first record that it saved.
  seller = new Seller(shop, requirements(), JSON.parse(records))
  const again = await startSession(new Buyer(vault, agent, shop.authority, chains, { received: 6 }), seller)
  assert.deepEqual([again.paid, again.delivered], [1, 6])
})

/** A seller that says whatever it likes about what it has delivered. */
async function dishonestSeller(shop: Signer, buyer: Buyer, delivered: number) {
  const place = placeFor(vault)
  const answer = new Answer(place, (await buyer.request()).invitation)
  const until = new Date(Date.now() + 60_000)
  const { frame: invitation } = await Invitation.open(place, shop, until, [
    { seal: Algorithm.AES_256_GCM, agreement: Algorithm.X_WING },
  ])
  const label = Buffer.concat([hexToBytes(buyer.chains.id), Uint8Array.of(0, 0, 0, delivered)])
  const source = await Source.open(place, shop, { answer, until, label })
  await buyer.begin({ opening: source.frame, invitation })
}

test('a seller that delivers nothing', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const first = new Buyer(vault, agent, shop.authority, chains, { window: 2 })
  await assert.rejects(dishonestSeller(shop, first, 2), /more than was paid/, 'nothing was paid yet')
  // It can say that everything was lost on the way, but not again and again.
  const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 2, maxLost: 4 })
  for (const lost of [0, 2, 4]) {
    await dishonestSeller(shop, buyer, buyer.paid)
    assert.equal(buyer.lost, lost)
    buyer.pay()
  }
  await assert.rejects(dishonestSeller(shop, buyer, buyer.paid), /did not arrive/)
  assert.equal(buyer.paid, 6)
  const { received, lost } = buyer
  const again = new Buyer(vault, agent, shop.authority, chains, { window: 2, maxLost: 4, received, lost })
  await assert.rejects(dishonestSeller(shop, again, again.paid), /did not arrive/, 'a restart does not change that')
})

test('what the seller could not send does not count as delivered', async () => {
  const shop = postQuantum()
  let broken = false
  const prove: Signer['prove'] = (...args) => {
    if (broken) throw new Error('the signer is down')
    return shop.prove(...args)
  }
  const buyer = new Buyer(vault, agent, shop.authority, await reserveStream(64, 5), { window: 2000 })
  const session = await startSession(buyer, new Seller({ authority: shop.authority, prove }, requirements()))
  session.receive(buyer.pay()!)
  const deliver = async () => {
    for (const frame of await session.deliver('goods')) buyer.receive(frame)
  }
  broken = true
  // A receipt is due after 1,000 deliveries, and it needs a signature.
  await assert.rejects(async () => {
    while (session.delivered < 2000) await deliver()
  }, /the signer is down/)
  const { delivered } = session
  assert.equal(buyer.received, delivered)
  broken = false
  await deliver()
  assert.deepEqual([session.delivered, buyer.received], [delivered + 1, delivered + 1])
})
