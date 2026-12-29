import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { Answer, Invitation, Source } from 'hapteron'
import {
  bytesToHex,
  createPublicClient,
  custom,
  decodeAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  getContract,
  hexToBytes,
  isAddressEqual,
  pad,
  zeroHash,
  type Address,
  type Hex,
} from 'viem'
import {
  Algorithm,
  BatchSender,
  Buyer,
  Group,
  HashChains,
  Key,
  Kind,
  PaymentChecker,
  Place,
  REQUESTS,
  Reason,
  Refused,
  RefusedByVault,
  Seller,
  SessionError,
  UnknownOutcome,
  Vault,
  approve,
  available,
  canCollect,
  chooseRequirement,
  collectArgs,
  createPaymentPayload,
  dataOf,
  explain,
  factoryAbi,
  findCollection,
  forwarderAbi,
  forwarderOf,
  fromHeader,
  isPostQuantum,
  isStopSecret,
  leashAbi,
  newSecret,
  paymentState,
  placeFor,
  possibleLoss,
  problemWith,
  quantumExposure,
  reservationId,
  signRequest,
  signersAbi,
  signersOf,
  rootStopHashOf,
  shapeOf,
  stopHashOf,
  toHeader,
  typedRequest,
  preparedFromJson,
  requestFromJson,
  requestToJson,
  wasCollected,
  withApprovals,
  type Approval,
  type Delivery,
  type PaymentPayload,
  type PaymentRequired,
  type SellerRequirements,
  type SignedRequest,
  type Signer,
  type Tree,
} from '../sdk/index.ts'
import { Remote as SharedRemote } from 'hapteron/remote'
import { Remote } from '../sdk/remote.ts'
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
  emergencySecret,
  env,
  hashBased,
  height,
  later,
  limits,
  newVault,
  postQuantum,
  refused,
  requirements,
  reserveStream,
  root,
  send,
  settings,
  startSession,
  stopSecret,
  vault,
  walletWith,
} from './setup.ts'

const text = (x: Delivery | undefined) => new TextDecoder().decode(x!.message)

// ---------------------------------------------------------------- who asks

test('a post-quantum agent pays, with a real ML-DSA-65 signature', async () => {
  const before = await balance(SHOP)
  await send(vault.draft(1).pay(SHOP, 3n * USD), agent)
  assert.equal((await balance(SHOP)) - before, 3n * USD)
  await refused(send(vault.draft(1).pay(SHOP, 48n * USD), agent), /^OverCap 1$/)
  const stranger = postQuantum()
  await refused(send(vault.draft(1).pay(SHOP, USD), stranger), /^NoSuchSigner$/)
  await vault.createAccount(stranger.authority)
  await refused(send(vault.draft(1).pay(SHOP, USD), stranger), /^OtherAuthority 1$/)
  // Whoever says that a request comes from somebody else needs a signature of them.
  const signed = await vault.sign(stranger, vault.draft(1).pay(SHOP, USD), { nonce: await vault.nonceOf(account(agent)) })
  const pretended = { ...signed, request: { ...signed.request, from: account(agent) } }
  assert.equal(await vault.refusal(pretended), 'BadSignature')
  assert.equal((await vault.submit(pretended))[0]!.receipt, undefined)
})

test('every kind of key that the chain can check works, with real signatures', async () => {
  const keys = [
    postQuantum(),
    hashBased(),
    classical(),
    new Group(2, [postQuantum(), classical()]),
    new Group(1, [postQuantum(), classical()]),
    new Group(2, [classical(), new Group(1, [hashBased(), postQuantum()])]),
  ]
  const draft = vault.draft(0)
  for (const key of keys) draft.addNode(0, limits(5n), key.authority, stopHashOf(vault, 0, newSecret()))
  await send(draft, root)
  const { nodes } = await vault.tree()
  assert.deepEqual(
    nodes.slice(2).map((n) => n.classical),
    [false, false, true, false, true, false],
  )
  for (const [i, key] of keys.entries()) {
    assert.equal(isPostQuantum(key.authority), !nodes[2 + i]!.classical)
    const before = await balance(SHOP)
    await send(vault.draft(2 + i).pay(SHOP, USD), key)
    assert.equal((await balance(SHOP)) - before, USD)
    await refused(send(vault.draft(2 + i).pay(SHOP, USD), keys[(i + 1) % keys.length]!), new RegExp(`^OtherAuthority ${2 + i}$`))
  }
  for (const algorithm of [Algorithm.P256, Algorithm.ED25519]) {
    const { authority } = Key.generate(algorithm)
    assert.throws(() => vault.draft(0).addNode(0, limits(5n), authority, stopHashOf(vault, 0, newSecret())), /cannot check/)
  }
})

test('an owner with keys of two algorithms, and both have to sign', async () => {
  const [lattice, hashes] = [postQuantum(), hashBased()]
  const owner = new Group(2, [lattice, hashes])
  const own = await newVault(zeroHash, owner)
  // Before any money goes in, an owner should see whether the chain accepts their signature. Nothing is sent for this.
  assert.equal(await own.refusal(await own.sign(owner, own.draft(0))), undefined)
  await own.send(owner, own.draft(0).withdraw(EMERGENCY_ADDRESS, USD))
  // One of the two alone is not enough, whichever it is, and not twice either.
  const signed = await own.sign(owner, own.draft(0).withdraw(EMERGENCY_ADDRESS, USD))
  const lists = [{ type: 'bytes[]' }, { type: 'bytes[]' }] as const
  const [accounts, signatures] = decodeAbiParameters(lists, signed.signature)
  for (const which of [[0], [1], [0, 0], [1, 1]]) {
    const signature = encodeAbiParameters(lists, [which.map((i) => accounts[i]!), which.map((i) => signatures[i]!)])
    assert.equal(await own.refusal({ ...signed, signature }), 'BadSignature')
  }
  assert.equal(await own.refusal(signed), undefined)
  const alone = new Group(2, [lattice, hashes.authority])
  assert.deepEqual(alone.authority, owner.authority)
  await assert.rejects(own.sign(alone, own.draft(0)), /needs 2 signatures/)
})

test('an account that pays for its own gas can call the vault itself', async () => {
  const wallet = await env.account()
  await send(vault.draft(0).addNode(0, limits(5n), wallet.account.address, stopHashOf(vault, 0, newSecret())), root)
  const own = new Vault(env.factory, vault.address, env.reader, wallet)
  const before = await balance(SHOP)
  await own.call(own.draft(2).pay(SHOP, USD))
  await own.call(
    own
      .draft(2)
      .pay(SHOP, USD)
      .addNode(2, limits(1n), postQuantum().authority, stopHashOf(own, 2, newSecret()), 3),
  )
  assert.equal((await balance(SHOP)) - before, 2n * USD)
  assert.equal((await vault.node(3)).status.parent, 2)
  await refused(own.call(own.draft(1).pay(SHOP, USD)), /^OtherAuthority 1$/)
})

test('the SDK and the contracts agree on addresses and ids', async () => {
  const [at, made] = [
    { address: vault.address, abi: leashAbi },
    { address: env.factory, abi: factoryAbi },
  ] as const
  const signers = { address: signersOf(vault), abi: signersAbi } as const
  const same = async (mine: Address, theirs: Promise<Address>) => assert.ok(isAddressEqual(mine, await theirs))
  const salt = pad('0x4d')
  assert.equal(
    reservationId(vault, 1, salt),
    await env.reader.readContract({ ...at, functionName: 'reservationId', args: [1n, salt] }),
  )
  await same(signersOf(vault), env.reader.readContract({ ...made, functionName: 'signers' }))
  await same(forwarderOf(vault), env.reader.readContract({ ...made, functionName: 'forwarder' }))
  await same(account(agent), Promise.resolve((await vault.node(1)).authority))
  const [one, two, three] = [postQuantum(), hashBased(), classical()]
  for (const key of [one, two]) {
    await same(
      account(key),
      env.reader.readContract({ ...signers, functionName: 'addressOf', args: [bytesToHex(key.authority.subarray(5))] }),
    )
  }
  const group = new Group(2, [one, two, three])
  const args = [[one, two, three].map(account), 2n] as const
  await same(account(group), env.reader.readContract({ ...signers, functionName: 'addressOfGroup', args }))

  // Somebody creates the group before its members exist. The vault would take it for a classical account until it is created again.
  const known = () => env.reader.readContract({ ...signers, functionName: 'isPostQuantum', args: [account(group)] })
  await env.relayer.writeContract({ ...signers, functionName: 'createGroup', args })
  assert.equal(await known(), false)
  await vault.createAccount(group.authority)
  assert.equal(await known(), true)
  const before = await height()
  await vault.createAccount(group.authority)
  assert.equal(await height(), before, 'everything exists already')
})

test('a secret stops only the node for which its hash was made', async () => {
  const secrets = [newSecret(), newSecret(), newSecret()]
  await send(vault.draft(0).addNode(0, limits(5n), postQuantum().authority, stopHashOf(vault, 0, secrets[0]!)), root)
  await send(vault.draft(0).addNode(1, limits(5n), postQuantum().authority, stopHashOf(vault, 0, secrets[1]!)), root) // should be 1
  let tree = await vault.tree()
  assert.equal(isStopSecret(tree, 2, secrets[0]!), true)
  assert.equal(isStopSecret(tree, 2, secrets[1]!), false)
  assert.equal(isStopSecret(tree, 3, secrets[1]!), false, 'the hash was made for another parent')
  await assert.rejects(vault.stopWithSecret(3, secrets[1]!), /BadSecret/)
  const otherVault = { chainId: vault.chainId, address: SHOP }
  await send(vault.draft(0).setStopHash(3, stopHashOf(otherVault, 1, secrets[1]!)), root)
  assert.equal(isStopSecret(await vault.tree(), 3, secrets[1]!), false, 'the hash was made for another vault')
  await send(
    vault
      .draft(0)
      .setStopHash(3, stopHashOf(vault, 1, secrets[1]!))
      .setStopHash(0, rootStopHashOf(secrets[2]!)),
    root,
  )
  assert.equal(isStopSecret(await vault.tree(), 0, secrets[2]!), true)
  await vault.stopWithSecret(3, secrets[1]!)
  await vault.stopWithSecret(2, secrets[0]!)
  tree = await vault.tree()
  assert.deepEqual(
    tree.nodes.map((n) => n.stopped),
    [false, false, true, true],
  )
})

test('the owner can withdraw everything, although an agent pays shortly before', async () => {
  const [{ free }, before] = [(await vault.tree()).funds, await balance(EMERGENCY_ADDRESS)]
  await send(vault.draft(1).pay(SHOP, 1n), agent)
  await refused(send(vault.draft(0).stopNode(1).withdraw(EMERGENCY_ADDRESS, free), root), /^NotEnoughFunds$/)
  await send(vault.draft(0).stopNode(1).withdrawAll(EMERGENCY_ADDRESS), root)
  assert.equal((await balance(EMERGENCY_ADDRESS)) - before, free - 1n)
})

test('what stolen keys and forged signatures can cost', () => {
  // The same trees as in lean/Leash/Examples.lean, below an owner with a cap of 100.
  const treeOf = (...nodes: [parent: number, cap: bigint, floor: bigint, classical: boolean][]): Tree => ({
    vault,
    now: 1,
    epoch: 0,
    funds: { free: 500n, total: 500n, epoch: 0 },
    reserved: 0n,
    nodes: [[0, 100n, 100n, false] as const, ...nodes].map(([parent, cap, floor, classical], id) => ({
      ...{ id, parent, cap, floor, classical, depth: 0, stopped: false, restricted: false, expiry: 2, epoch: 0 },
      ...{ used: 0n, childFloors: 0n, authority: SHOP, stopHash: zeroHash },
    })),
  })
  const wallet = [0, 50n, 0n, true] as [number, bigint, bigint, boolean]
  assert.equal(quantumExposure(treeOf([0, 5n, 0n, true], [1, 5n, 0n, false], [0, 50n, 0n, false])), 5n)
  assert.equal(quantumExposure(treeOf(wallet, wallet, wallet)), 100n, 'more than the owner has cannot go')
  const tree = treeOf([0, 60n, 40n, false], wallet, wallet)
  assert.equal(quantumExposure(tree), 60n, 'the floor of node 1 stays')
  assert.equal(
    possibleLoss(tree, (n) => n.id === 1),
    60n,
  )
  assert.equal(
    possibleLoss(tree, (n) => n.id === 0),
    500n,
    'the owner can withdraw everything',
  )
  tree.nodes[2]!.expiry = 1
  assert.equal(quantumExposure(tree), 50n)
  tree.nodes[1]!.stopped = true
  tree.nodes[2]!.expiry = 2
  assert.equal(quantumExposure(tree), 100n, 'a stopped node keeps nothing')
})

test('the SDK and the vault agree on what every node can spend', async () => {
  const keys: Signer[] = [root, agent]
  for (const [parent, cap, floor, old] of [
    [0, 100n, 20n, false],
    [1, 40n, 5n, true],
    [2, 30n, 20n, false],
    [3, 40n, 5n, true],
  ] as const) {
    const key = old ? classical() : postQuantum()
    await send(vault.draft(0).addNode(parent, limits(cap, floor), key.authority, stopHashOf(vault, parent, newSecret())), root)
    keys.push(key)
  }
  const compare = async () => {
    const tree = await vault.tree()
    for (const { id } of tree.nodes) {
      const onChain = await env.reader.readContract({
        address: vault.address,
        abi: leashAbi,
        functionName: 'available',
        args: [BigInt(id)],
      })
      assert.equal(available(tree, id), onChain, `node ${id}`)
    }
    return tree
  }
  let tree = await compare()
  assert.equal(quantumExposure(tree), 40n * USD, 'node 3 counts, node 5 is already inside it')
  for (const [node, amount] of [
    [4, 25n],
    [5, 3n],
    [2, 10n],
    [1, 7n],
    [3, 9n],
  ] as const) {
    await send(vault.draft(node).pay(SHOP, amount * USD), keys[node]!)
    await compare()
  }
  await env.chain.wait(DAY)
  tree = await compare()
  assert.equal(available(tree, 1), 45n * USD, 'a new day: the cap of node 1, minus the floor of node 3')
})

// ---------------------------------------------------------------- one signature for many requests

test('agents that share a key share a signature', async () => {
  const key = postQuantum()
  const [a, b, c] = (await addAgents(3, key)) as [number, number, number]
  const before = await balance(SHOP)
  const outcomes = await vault.sendAll(key, [
    vault.draft(a).pay(SHOP, USD),
    vault.draft(b).pay(SHOP, 2n * USD),
    vault
      .draft(c)
      .pay(SHOP, USD)
      .pay(SHOP, 10n * USD),
    vault.draft(a).pay(SHOP, 3n * USD),
    vault.draft(1).pay(SHOP, USD),
  ])
  assert.deepEqual(
    outcomes.map((o) => o.refused),
    [undefined, undefined, 'OverCap', undefined, 'OtherAuthority'],
  )
  assert.equal((await balance(SHOP)) - before, 6n * USD, 'of the two payments of c, none was made')
  const transactions = new Set(outcomes.flatMap((o) => o.receipt?.transactionHash ?? []))
  assert.equal(transactions.size, 1)

  // If nothing can be carried out, nothing is sent, and the reasons are more exact.
  const block = await height()
  const none = await vault.sendAll(key, [vault.draft(a).pay(SHOP, 11n * USD), vault.draft(1).pay(SHOP, USD)])
  assert.deepEqual(none, [{ refused: `OverCap ${a}` }, { refused: 'OtherAuthority 1' }])
  assert.equal(await height(), block)

  // Five payments together cost less than half of five alone.
  const five = () => [a, b, c, a, b].map((n) => vault.draft(n).pay(SHOP, 1n))
  const [together] = await vault.sendAll(key, five())
  let sum = 0n
  for (const draft of five()) sum += (await send(draft, key)).gasUsed
  assert.ok(together!.receipt!.gasUsed * 2n < sum, `${together!.receipt!.gasUsed} together, ${sum} alone`)
})

test('drafts that arrive while a transaction is on its way are sent together', async () => {
  const key = postQuantum()
  const nodes = await addAgents(4, key)
  const sender = new BatchSender(vault, key)
  const before = await balance(SHOP)
  const first = Array.from({ length: 10 }, (_, i) => sender.send(vault.draft(nodes[i % 4]!).pay(SHOP, 1n)))
  await first[0]
  const second = Array.from({ length: 10 }, (_, i) => sender.send(vault.draft(nodes[i % 4]!).pay(SHOP, i === 7 ? 11n * USD : 1n)))
  const results = await Promise.allSettled([...first, ...second])
  assert.equal((await balance(SHOP)) - before, 19n)
  const wrong = results.filter((r) => r.status === 'rejected')
  assert.equal(wrong.length, 1)
  assert.ok(wrong[0]!.reason instanceof RefusedByVault)
  assert.equal(wrong[0]!.reason.message, 'OverCap')
  const hashes = results.flatMap((r) => (r.status === 'fulfilled' ? r.value.transactionHash : []))
  assert.equal(new Set(hashes).size, 2, '20 drafts, two transactions')
})

test('a request happens once, whoever sends it', async () => {
  const key = postQuantum()
  const [a, b] = (await addAgents(2, key)) as [number, number]
  const somebody = new Vault(env.factory, vault.address, env.reader, await env.account())
  let taken: SignedRequest | undefined
  /** Just before our transaction arrives, somebody takes the request out of it and sends it first. */
  const relayer = walletWith(async (call) => {
    if (taken) await somebody.submit(taken)
    taken = undefined
    return env.relayer.writeContract({ ...call, gas: 9_000_000n })
  })
  const overtaken = new Vault(env.factory, vault.address, env.reader, relayer)
  const before = await balance(SHOP)

  const two = await vault.sign(
    key,
    [a, b].map((n) => vault.draft(n).pay(SHOP, 1n)),
  )
  taken = two
  const outcomes = await overtaken.submit(two)
  assert.ok(
    outcomes.every((o) => o.receipt),
    'our transaction failed, but the payments were made',
  )
  assert.ok(isAddressEqual(outcomes[0]!.receipt!.from, somebody.relayer.account.address))
  assert.equal((await balance(SHOP)) - before, 2n)
  const again = await vault.submit(two) // it has happened already, so this only finds it
  assert.deepEqual(
    again.map((o) => o.receipt?.transactionHash),
    outcomes.map((o) => o.receipt!.transactionHash),
  )
  assert.equal((await balance(SHOP)) - before, 2n)

  // Of two requests with the same number, only one can happen.
  const [one, other] = [await vault.sign(key, vault.draft(a).pay(SHOP, 1n)), await vault.sign(key, vault.draft(a).pay(SHOP, 2n))]
  assert.equal(one.request.nonce, other.request.nonce)
  assert.ok((await vault.submit(one))[0]!.receipt)
  assert.deepEqual(await vault.submit(other), [{ refused: 'NonceUsed' }])
  assert.equal((await balance(SHOP)) - before, 3n)
  // This is still known much later.
  for (let i = 0; i < 250; i++) await env.chain.wait(0)
  assert.ok((await vault.submit(one))[0]!.receipt)
  assert.deepEqual(await vault.submit(other), [{ refused: 'NonceUsed' }])
})

test('requests are carried out in their order and before their deadline', async () => {
  const nonce = await vault.nonceOf(account(agent))
  const second = await vault.sign(agent, vault.draft(1).pay(SHOP, 1n), { nonce: nonce + 1n })
  assert.equal(await vault.refusal(second), 'NonceTooHigh')
  const first = await vault.sign(agent, vault.draft(1).pay(SHOP, 51n * USD), { lifetime: 60 })
  assert.equal(await vault.refusal(first), 'OverCap 1')
  // Others may have the request too, so this is not final before its deadline.
  assert.match(String((await vault.submit(first))[0]!.error), /not carried out until now, .*: OverCap 1$/)
  await env.chain.wait(61)
  assert.deepEqual(await vault.submit(first), [{ refused: 'Expired' }])
  await send(vault.draft(1).pay(SHOP, 1n), agent) // what was refused has not used up its number, so this one gets it
  assert.ok((await vault.submit(second))[0]!.receipt)
})

test('many drafts go in several transactions, and what happened to each is known', async () => {
  const key = postQuantum()
  const [a, b] = (await addAgents(2, key)) as [number, number]
  // Most of them are empty, which is quick. Every tenth pays.
  const drafts = Array.from({ length: 130 }, (_, i) => vault.draft(i % 2 ? a : b))
  for (let i = 0; i < 130; i += 10) drafts[i]!.pay(SHOP, 1n)
  const large = vault.draft(a)
  for (let i = 0; i < 11; i++) large.pay(SHOP, 1n)
  drafts.splice(50, 0, large)
  let sent = 0
  const relayer = walletWith(async (call) => {
    if (++sent >= 3) throw new Error('the connection is gone')
    return env.relayer.writeContract(call)
  })
  const interrupted = new Vault(env.factory, vault.address, env.reader, relayer)
  const before = await balance(SHOP)
  const outcomes = await interrupted.sendAll(key, drafts)
  assert.equal(sent, 7, '50, the large one, and 80, which are tried five times')
  assert.ok(outcomes[50]!.receipt)
  assert.equal(outcomes.filter((o) => o.receipt).length, 51)
  assert.equal(outcomes.filter((o) => /connection/.test(String(o.error))).length, 80)
  assert.equal((await balance(SHOP)) - before, 16n)
  const missing = await vault.sendAll(
    key,
    drafts.filter((_, i) => outcomes[i]!.error),
  )
  assert.ok(missing.every((o) => o.receipt))
  assert.equal((await balance(SHOP)) - before, 24n)
})

test('drafts that need more gas together than one request may use are divided', async () => {
  const drafts = Array.from({ length: 40 }, () =>
    vault.draft(0).addNode(0, limits(1n), agent.authority, stopHashOf(vault, 0, newSecret())),
  )
  drafts[7] = vault.draft(0).addNode(99, limits(1n), agent.authority, stopHashOf(vault, 99, newSecret()))
  const signed = await vault.sign(root, drafts, { gas: 5_000_000n })
  assert.equal(await vault.refusal(signed), 'TooLittleGas')
  const outcomes = await vault.sendAll(root, drafts, { gas: 5_000_000n })
  assert.deepEqual(outcomes.map((o) => o.refused).filter(Boolean), ['NoSuchNode'])
  assert.equal(outcomes[7]!.refused, 'NoSuchNode')
  assert.equal(new Set(outcomes.flatMap((o) => o.receipt?.transactionHash ?? [])).size, 2)
  assert.equal(await vault.size(), 2 + 39)
})

test('a relayer that looks for the least gas does not get payments skipped', async () => {
  const key = postQuantum()
  const nodes = await addAgents(3, key)
  const {
    request: { nonce: _, ...request },
    signature,
  } = await vault.sign(
    key,
    nodes.map((n) => vault.draft(n).pay(SHOP, 1n)),
  )
  const call = {
    address: forwarderOf(vault),
    abi: forwarderAbi,
    functionName: 'execute',
    args: [{ ...request, signature }],
    account: env.relayer.account,
  } as const
  const works = async (gas: bigint) =>
    env.reader.simulateContract({ ...call, gas }).then(
      () => true,
      () => false,
    )
  let [low, high] = [21_000n, 15_000_000n]
  while (high - low > 100n) {
    const middle = (low + high) / 2n
    if (await works(middle)) high = middle
    else low = middle
  }
  const before = await balance(SHOP)
  const hash = await env.relayer.writeContract({ ...call, gas: high })
  await env.reader.waitForTransactionReceipt({ hash })
  assert.equal((await balance(SHOP)) - before, 3n)
})

test('a new node gets the number that was agreed, or none', async () => {
  const next = await vault.size()
  const draft = () =>
    vault
      .draft(0)
      .addNode(0, limits(5n), agent.authority, stopHashOf(vault, 0, newSecret()), next)
      .allowPayee(next, SHOP)
      .restrictPayees(next, true)
  await send(draft(), root)
  await refused(send(draft(), root), new RegExp(`^OtherNumber ${next + 1}$`))
  assert.equal((await vault.node(next)).status.restricted, true)
  await refused(send(vault.draft(next).pay(EMERGENCY_ADDRESS, 1n), agent), /^PayeeNotAllowed/)
  await send(vault.draft(next).pay(SHOP, 1n), agent)
})

const { HAPTERON: tool, HAPTEROND: daemon } = process.env
test(
  'agents whose keys are in another process',
  { skip: !(tool && daemon) && 'HAPTERON and HAPTEROND do not name the programs' },
  async (t) => {
    const folder = await mkdtemp(join(tmpdir(), 'leash'))
    const socket = join(folder, 'socket')
    const names = ['one', 'two', 'three']
    const files = names.map((name) => join(folder, name))
    const authorities = files.map((file) =>
      hexToBytes(`0x${execFileSync(tool!, ['keygen', 'ml-dsa-65', file], { encoding: 'utf8' }).trim()}`),
    )
    // This process signs only requests.
    const child = spawn(daemon!, ['leash', socket, ...names.map((name, i) => `${name}=${files[i]}:message`)], { stdio: 'ignore' })
    t.after(async () => {
      child.kill()
      await rm(folder, { recursive: true })
    })
    for (let i = 0; i < 100 && !(await Remote.keys(socket).catch(() => undefined)); i++) await sleep(20)

    const size = await vault.size()
    const draft = vault.draft(0)
    for (const authority of authorities) draft.addNode(0, limits(5n), authority, stopHashOf(vault, 0, newSecret()))
    await send(draft, root)
    const before = await balance(SHOP)
    // Each agent has its own connection and its own key, and knows nothing of the others.
    await Promise.all(
      names.map(async (name, i) => {
        const [key, wallet] = [await Remote.open(socket, name), await env.account()]
        const own = new Vault(env.factory, vault.address, env.reader, wallet)
        for (let n = 0; n < 4; n++) await own.send(key, own.draft(size + i).pay(SHOP, 1n))
        key.close()
      }),
    )
    assert.equal((await balance(SHOP)) - before, 12n)

    // For others, the same process signs a list of what waits at the same time, and the chain cannot check lists.
    const [mine, theirs] = [await Remote.open(socket, 'one'), await SharedRemote.open(socket, 'one')]
    const place = new Place(REQUESTS)
    const busy = Promise.all(Array.from({ length: 500 }, (_, i) => theirs.prove(place, Kind.MESSAGE, String(i))))
    const message = { from: account(mine), to: vault.address, value: 0n, gas: 1n, deadline: 1, data: '0x' } as const
    const signatures = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        signRequest(signersOf(vault), mine, typedRequest(vault.chainId, forwarderOf(vault), { ...message, nonce: BigInt(i) })),
      ),
    )
    assert.ok(signatures.every((s) => s.length === 2 + 2 * 3309))
    assert.ok((await busy).some((proof) => proof[0] === 3))
    await Promise.all([1n, 2n].map((amount) => vault.send(mine, vault.draft(size).pay(SHOP, amount))))
    assert.equal((await balance(SHOP)) - before, 15n)
    mine.close()
    theirs.close()

    // For the beginning of a stream, the same key is needed in a second process, which signs for the domain of the vault.
    const key = await Remote.open(socket, 'one')
    await assert.rejects(
      new Buyer(vault, key, agent.authority, await reserveStream(8, 3)).request(),
      (e) => e instanceof Refused && e.code === Reason.NOT_ALLOWED,
    )
    const second = join(folder, 'second')
    const other = spawn(
      daemon!,
      [`leash:eip155:${vault.chainId}:${vault.address.toLowerCase()}`, second, `one=${files[0]}:invite,open`],
      { stdio: 'ignore' },
    )
    t.after(() => void other.kill())
    for (let i = 0; i < 100 && !(await Remote.keys(second).catch(() => undefined)); i++) await sleep(20)
    const stream = vault.draft(size)
    const chains = stream.reserveStream({ payee: SHOP, price: PRICE, expiry: later(), chainLength: 8, treeHeight: 3 })
    await send(stream, key)
    const streamKey = await Remote.open(second, 'one')
    const buyer = new Buyer(vault, streamKey, agent.authority, chains, { window: 2 })
    const session = await startSession(buyer, new Seller(agent, requirements()))
    session.receive(buyer.pay()!)
    assert.equal(text(buyer.receive((await session.deliver('hello'))[0]!)), 'hello')
    streamKey.close()
    key.close()
  },
)

// ---------------------------------------------------------------- streams and sessions

test('an agent and a shop: signatures only to begin, one hash per payment, one claim at the end', async () => {
  const shop = postQuantum()
  const chains = await reserveStream()
  assert.equal((await vault.reservation(chains.id)).left, 409_600n)
  const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 5 })
  const seller = new Seller(shop, requirements())
  const session = await startSession(buyer, seller)
  assert.equal(new TextDecoder().decode(session.receive(buyer.send('tell me a story'))), 'tell me a story')

  let payments = 0
  let story = ''
  while (session.delivered < 1000) {
    const payment = buyer.pay()
    if (payment) {
      payments++
      assert.equal(session.receive(payment), undefined)
    }
    let units = 0
    for (;;) {
      const frames = session.delivered < 1000 ? await session.deliver(`word ${session.delivered} `) : []
      if (frames.length === 0) break
      for (const frame of frames) {
        const got = buyer.receive(frame)
        if (got) story += text(got)
        units += got?.units ?? 0
      }
    }
    assert.ok(units > 0, 'the stream must not stall')
    assert.ok(buyer.paid - buyer.received <= 5 && session.delivered <= session.paid)
  }
  assert.equal(payments, 200)
  assert.equal(story.split(' ').length, 2001)

  // A receipt: with it, the agent can show anybody what the shop has sent.
  assert.equal(buyer.receive(await session.receipt()), undefined)
  const place = placeFor(vault)
  const message = Buffer.concat([Uint8Array.of(0, 0, 0, 1), Buffer.from('word 41 ')])
  const evidence = place.checkEvidence(shop.authority, message, buyer.evidence(41n))
  assert.equal(evidence.position, 41n)
  assert.equal(bytesToHex(evidence.label.subarray(0, 32)), chains.id)
  assert.throws(() => place.checkEvidence(shop.authority, Buffer.concat([message, message]), buyer.evidence(41n)))

  const before = await balance(SHOP)
  await seller.claim(vault, chains.id)
  assert.equal((await balance(SHOP)) - before, 100_000n)
  assert.equal(await seller.claim(vault, chains.id), undefined, 'nothing is left to claim')
  await refused(vault.release(chains.id), /^TooEarly/)
  await env.chain.wait(DAY + 1)
  await vault.release(chains.id)
  assert.equal((await vault.reservation(chains.id)).left, 0n)
  assert.equal(await seller.claim(vault, chains.id), undefined)
  seller.removeRecord(chains.id)
  assert.deepEqual(seller.records(), [])
})

test('a wallet can buy too', async () => {
  const [buyerKey, shop] = [classical(), postQuantum()]
  const [node] = (await addAgents(1, buyerKey)) as [number]
  const draft = vault.draft(node)
  const chains = draft.reserveStream({ payee: SHOP, price: PRICE, expiry: later(), chainLength: 8, treeHeight: 3 })
  await send(draft, buyerKey)
  const buyer = new Buyer(vault, buyerKey, shop.authority, chains, { window: 2 })
  const session = await startSession(buyer, new Seller(shop, requirements()))
  session.receive(buyer.pay()!)
  assert.equal(text(buyer.receive((await session.deliver('hello'))[0]!)), 'hello')
})

test('a seller accepts only streams that meet its requirements', async () => {
  const [shop, stranger] = [postQuantum(), postQuantum()]
  const chains = await reserveStream(8, 3)
  const refuses = (why: RegExp, more: Partial<SellerRequirements>, buyer = new Buyer(vault, agent, shop.authority, chains)) =>
    assert.rejects(startSession(buyer, new Seller(shop, requirements(more))), why)
  await refuses(/not a vault/, { factory: await env.deploy('LeashFactory') })
  await refuses(/another token/, { token: EMERGENCY_ADDRESS })
  await refuses(/pays somebody else/, { payee: EMERGENCY_ADDRESS })
  await refuses(/too little/, { price: PRICE + 1n })
  await refuses(/too long/, { maxChainLength: 7 })
  await refuses(/too long/, {}, new Buyer(vault, agent, shop.authority, await reserveStream(1025, 0)))
  await refuses(/too soon/, { seconds: DAY + 100 })
  await refuses(/belongs to somebody else/, {}, new Buyer(vault, stranger, shop.authority, chains))
  await refuses(/opened by somebody else/, {}, new Buyer(vault, agent, stranger.authority, chains))
  const draft = vault.draft(1)
  const { id } = draft.reserveOneTimePayment(SHOP, USD, later())
  await send(draft, agent)
  const request = await new Buyer(vault, agent, shop.authority, chains).request()
  await assert.rejects(new Seller(shop, requirements()).accept(vault, { ...request, reservation: id }), /no such stream/)
  const short = new Buyer(vault, agent, shop.authority, await reserveStream(8, 3, env.chain.now + 4 * 3600 - 60))
  await refuses(/too soon/, {}, short)

  // While there is time to claim, it delivers. Then it stops.
  const buyer = new Buyer(vault, agent, shop.authority, await reserveStream(8, 3, env.chain.now + 700), { window: 2 })
  const session = await startSession(buyer, new Seller(shop, requirements({ seconds: 698 })))
  session.receive(buyer.pay()!)
  assert.equal((await session.deliver('in time')).length, 1)
  await sleep(2500)
  await assert.rejects(session.deliver('too late'), /expires soon/)
})

test('one payment counts once, also with two connections at the same time', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const seller = new Seller(shop, requirements())
  const [one, two] = [1, 2].map(() => new Buyer(vault, agent, shop.authority, chains, { window: 4 })) as [Buyer, Buyer]
  const [sessionOne, sessionTwo] = await Promise.all([startSession(one, seller), startSession(two, seller)])
  // Only the one that has begun last goes on.
  const paid = [one.pay()!, two.pay()!] as const
  const both = [sessionOne, sessionTwo] as const
  const isOver = both.map((s, i) => {
    try {
      s.receive(paid[i]!)
      return false
    } catch (e) {
      assert.ok(because('BeginAgain')(e))
      return true
    }
  })
  assert.deepEqual([...isOver].sort(), [false, true])
  const [session, over] = isOver[0] ? [sessionTwo, sessionOne] : [sessionOne, sessionTwo]
  let delivered = 0
  for (let i = 0; i < 8; i++) delivered += (await session.deliver('x')).length
  await assert.rejects(over.deliver('x'), because('BeginAgain'))
  assert.equal(delivered, 4)
  assert.equal(session.paid, 4)
})

test('a session goes on after the connection broke', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 3 })
  const seller = new Seller(shop, requirements())
  let session = await startSession(buyer, seller)
  session.receive(buyer.pay()!)
  buyer.receive((await session.deliver('a'))[0]!)
  await session.deliver('b') // this one never arrives
  buyer.pay() // and neither does this payment
  session = await startSession(buyer, seller)
  assert.equal(buyer.received, 2, 'what was lost on the path counts as received')
  session.receive(buyer.pay()!)
  assert.equal(session.paid, 5)
  for (const x of 'cde') assert.equal(text(buyer.receive((await session.deliver(x))[0]!)), x)
  assert.deepEqual(await session.deliver('f'), [])
})

const because = (reason: string) => (e: unknown) => e instanceof SessionError && e.reason === reason

test('the seller does not notice that a connection broke, and the buyer begins again', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 3 })
  const seller = new Seller(shop, requirements())
  const old = await startSession(buyer, seller)
  old.receive(buyer.pay()!)

  // The buyer connects again. Before it has begun, the seller goes on to deliver on the old connection.
  const { reservation, invitation } = await buyer.request()
  let session = await seller.accept(vault, { reservation, invitation })
  for (const x of 'ab') await old.deliver(x) // nobody gets these
  const opening = await buyer.begin(session.reply)
  assert.throws(() => session.begin(opening), because('BeginAgain'))
  await assert.rejects(session.deliver('c'), /has not begun/)
  await assert.rejects(old.deliver('c'), because('BeginAgain'), 'this connection is over')
  session = await startSession(buyer, seller)
  assert.deepEqual([buyer.received, buyer.lost, session.delivered], [2, 2, 2])

  // Now both sides agree on what was delivered, so the stream goes on. Before, each of them could wait for the other for ever.
  session.receive(buyer.pay()!)
  for (const x of 'cde') assert.equal(text(buyer.receive((await session.deliver(x))[0]!)), x)
  const late = buyer.pay()!
  await startSession(buyer, seller)
  assert.throws(() => session.receive(late), because('BeginAgain'))

  // Whoever has seen an old request cannot end a session with it, because the buyer has to sign once more.
  const current = await startSession(buyer, seller)
  await seller.accept(vault, { reservation, invitation })
  current.receive(buyer.pay()!)
  assert.equal((await current.deliver('f')).length, 1)
})

test('a long stream survives more broken connections than a short one', async () => {
  const shop = postQuantum()
  const begin = async (received: number, lost: number) => {
    const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 4, received, lost })
    return startSession(
      buyer,
      new Seller(shop, requirements(), [[chains.id, { paid: chains.payment(received + 4, true), delivered: received + 4 }]]),
    )
  }
  const chains = await reserveStream(64, 6)
  await begin(100, 36) // 40 are ten windows, and one more for 100 units
  await assert.rejects(begin(100, 38), because('TooMuchLost'))
  await begin(2000, 56)
  await assert.rejects(begin(2000, 57), because('TooMuchLost'))
})

test('a seller claims, gives back what is left, and forgets the stream', async () => {
  const shop = postQuantum()
  const payee = env.relayer.account.address
  const seller = new Seller(shop, requirements({ payee }))
  const before = available(await vault.tree(), 1)
  const draft = vault.draft(1)
  const chains = draft.reserveStream({ payee, price: PRICE, expiry: later(), units: 1000 })
  await send(draft, agent)
  assert.equal(chains.units, 1000)
  const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 10 })
  const session = await startSession(buyer, seller)
  session.receive(buyer.pay()!)
  assert.deepEqual(seller.record(chains.id), { paid: chains.payment(10, true), delivered: 0 })
  assert.ok(await seller.claim(vault, chains.id))
  assert.equal(await seller.claim(vault, chains.id), undefined, 'all of it was claimed before')
  assert.equal(available(await vault.tree(), 1), before - 1000n * PRICE, 'the rest is still reserved')

  const elsewhere = new Vault(env.factory, vault.address, env.reader, await env.account())
  await assert.rejects(seller.end(elsewhere, chains.id), /only the payee/)
  await seller.end(vault, chains.id)
  assert.equal(available(await vault.tree(), 1), before - 10n * PRICE)
  assert.deepEqual([seller.records(), seller.record(chains.id)], [[], undefined])
  await assert.rejects(startSession(buyer, seller), because('NotFound'))

  // Everything was used. Then a claim that is repeated because its answer was lost is no error either.
  const all = vault.draft(1)
  const small = all.reserveStream({ payee, price: PRICE, expiry: later(), units: 5 })
  await send(all, agent)
  const second = new Buyer(vault, agent, shop.authority, small, { window: 5 })
  const other = await startSession(second, seller)
  other.receive(second.pay()!)
  assert.ok(await seller.claim(vault, small.id))
  assert.equal(await seller.claim(vault, small.id), undefined)
  await seller.end(vault, small.id)
  assert.deepEqual(seller.records(), [])
})

test('a stream has at least the units that were asked for, and few more', () => {
  for (const units of [1, 2, 255, 256, 257, 1000, 90_000, 1_000_001, 2 ** 31 - 1, 2 ** 31]) {
    const { chainLength, treeHeight } = shapeOf(units)
    const all = chainLength * 2 ** treeHeight
    assert.ok(all >= units && all <= units * 1.01 && chainLength <= 256, `${units}: ${chainLength} * 2^${treeHeight}`)
  }
  for (const units of [0, -1, 1.5, 2 ** 31 + 1, NaN]) assert.throws(() => shapeOf(units), RangeError)
})

test('headers are the same as those of other libraries', () => {
  const value = { url: 'https://shop.example/bücher', text: '日本 ✓', amount: '5' }
  assert.equal(toHeader(value), Buffer.from(JSON.stringify(value)).toString('base64'))
  assert.deepEqual(fromHeader(toHeader(value)), value)
})

test('both sides can stop their programs and go on later', async () => {
  const shop = postQuantum()
  const [seed, chainLength, treeHeight] = [newSecret(), 8, 3]
  const draft = vault.draft(1)
  const { id } = draft.reserveStream({ payee: SHOP, price: PRICE, expiry: later(), chainLength, treeHeight, seed })
  await send(draft, agent)
  let buyer = new Buyer(vault, agent, shop.authority, new HashChains(id, seed, chainLength, treeHeight), { window: 3 })
  let seller = new Seller(shop, requirements())
  let session = await startSession(buyer, seller)
  session.receive(buyer.pay()!)
  buyer.receive((await session.deliver('a'))[0]!)
  // Both save what they know. The buyer has paid for 3 and got 1.
  const [records, received] = [JSON.stringify(seller.records()), buyer.received]
  buyer = new Buyer(vault, agent, shop.authority, new HashChains(id, seed, chainLength, treeHeight), { window: 3, received })
  seller = new Seller(shop, requirements(), JSON.parse(records))
  session = await startSession(buyer, seller)
  assert.deepEqual([session.paid, session.delivered], [3, 1])
  for (const x of 'bc') assert.equal(text(buyer.receive((await session.deliver(x))[0]!)), x)
  session.receive(buyer.pay()!)
  assert.equal(session.paid, 6)
  // A seller that saved nothing knows from the chain what it has claimed, and does not deliver for it again.
  await seller.claim(vault, id)
  session = await startSession(
    new Buyer(vault, agent, shop.authority, new HashChains(id, seed, chainLength, treeHeight), { window: 3, received: 3 }),
    new Seller(shop, requirements()),
  )
  assert.deepEqual([session.paid, session.delivered], [0, 6])
  // And one that was not running at the end can still claim.
  const last = new Seller(shop, requirements(), seller.records())
  assert.equal(await last.claim(vault, id), undefined)
  const mixed = new Seller(shop, requirements(), [[(await reserveStream(8, 3)).id, seller.records()[0]![1]]])
  await assert.rejects(mixed.claim(vault, mixed.records()[0]![0]), /does not belong/)
})

test('a buyer refuses a seller that claims to have delivered more than was paid', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  /** A seller that sends whatever numbers it likes. */
  const dishonestSeller = async (buyer: Buyer, delivered: number, id = chains.id) => {
    const place = placeFor(vault)
    const answer = new Answer(place, (await buyer.request()).invitation)
    const until = new Date(Date.now() + 60_000)
    const offers = [{ seal: Algorithm.AES_256_GCM, agreement: Algorithm.X_WING }]
    const { frame: invitation } = await Invitation.open(place, shop, until, offers)
    const label = Buffer.concat([hexToBytes(id), Uint8Array.of(0, 0, 0, delivered)])
    const source = await Source.open(place, shop, { answer, until, label })
    await buyer.begin({ opening: source.frame, invitation })
    return (units: number) => source.data(Buffer.concat([Uint8Array.of(0, 0, 0, units), Buffer.from('nothing')]))
  }
  const buyer = () => new Buyer(vault, agent, shop.authority, chains, { window: 2 })
  await assert.rejects(dishonestSeller(buyer(), 3), /more than was paid/)
  await assert.rejects(dishonestSeller(buyer(), 0, zeroHash), /another reservation/)
  const [b, before] = [buyer(), buyer()]
  const deliver = await dishonestSeller(b, 0)
  b.pay()
  assert.throws(() => b.receive(deliver(3)), /more than was paid/)
  assert.equal(b.received, 0)
  const early = await dishonestSeller(before, 0)
  assert.throws(() => before.receive(early(1)), /more than was paid/, 'nothing was paid yet')
})

test('a changed frame is refused', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const buyer = new Buyer(vault, agent, shop.authority, chains, { window: 2 })
  const session = await startSession(buyer, new Seller(shop, requirements()))
  const payment = buyer.pay()!
  assert.throws(() => session.receive(payment.map((x, i) => (i === 40 ? x ^ 1 : x))))
  session.receive(payment)
  assert.throws(() => session.receive(payment), 'the same frame again')
  const [frame] = await session.deliver('goods')
  assert.throws(() => buyer.receive(frame!.map((x, i) => (i === 30 ? x ^ 1 : x))))
  assert.ok(!Buffer.from(frame!).includes('goods'), 'nobody else can read it')
  assert.equal(new TextDecoder().decode(buyer.receive(frame!)!.message), 'goods')
})

test('a seller refuses payments that are not genuine', async () => {
  const stream = { payee: SHOP, price: 1n, expiry: later(), chainLength: 8, treeHeight: 3 }
  const chains = vault.draft(1).reserveStream(stream)
  const other = vault.draft(1).reserveStream(stream)
  const checker = new PaymentChecker(chains)
  assert.equal(checker.accept(chains.payment(3, false)), false, 'the first link of a chain needs its path')
  assert.equal(checker.accept(other.payment(3, true)), false, 'a link of another reservation')
  assert.ok(checker.accept(chains.payment(3, true)))
  assert.equal(checker.accept({ ...chains.payment(3, true), units: 4 }), false, 'the same link presented as a later one')
  assert.equal(checker.accept(chains.payment(2, true)), false, 'going backwards')
  assert.equal(checker.accept(chains.payment(3, true)), false, 'the same payment twice')
  assert.equal(checker.accept({ units: 5, value: '0x12' }), false)
  assert.equal(checker.accept({ units: 5, value: 'nonsense' as Hex }), false)
  assert.equal(checker.accept({ units: 9, value: chains.payment(9, false).value, path: ['0x', '0x', '0x'] }), false)
  assert.equal(checker.accept({ ...chains.payment(64, true), units: 65 }), false)
  assert.equal(checker.units, 3)
  assert.ok(checker.accept(chains.payment(8, false)))
  assert.ok(checker.accept(chains.payment(64, true)))
  assert.equal(checker.units, 64)
})

// ---------------------------------------------------------------- x402, emergencies, and the rest

test('an x402 shop is paid with a one-time payment and needs to know nothing about LEASH', async () => {
  const required: PaymentRequired = {
    x402Version: 2,
    resource: { url: 'https://shop.example/report' },
    accepts: [
      {
        scheme: 'exact',
        network: `eip155:${vault.chainId}`,
        amount: '2000000',
        asset: env.usd.address,
        payTo: SHOP,
        maxTimeoutSeconds: 60,
      },
    ],
  }
  const accepted = chooseRequirement(required, vault, await vault.token())
  const elsewhere = {
    ...required,
    accepts: [
      { ...accepted, network: 'eip155:1' },
      { ...accepted, asset: SHOP },
    ],
  }
  assert.throws(() => chooseRequirement(elsewhere, vault, env.usd.address), /does not accept the token/)
  const draft = vault.draft(1)
  const payment = draft.reserveOneTimePayment(accepted.payTo, BigInt(accepted.amount), env.chain.now + accepted.maxTimeoutSeconds)
  const payload = createPaymentPayload(required, accepted, vault.address, payment)
  assert.equal(await canCollect(env.reader, payload, accepted), false, 'nothing is reserved yet')
  await send(draft, agent)
  assert.equal(await canCollect(env.reader, payload, accepted), true)
  // The payment has to be what the shop asked for, whatever the buyer says.
  for (const other of [{ amount: '2000001' }, { payTo: EMERGENCY_ADDRESS }, { asset: await env.deploy('TestDollar') }]) {
    assert.equal(await canCollect(env.reader, payload, { ...accepted, ...other }), false)
  }
  const nonsense = {
    ...payload,
    payload: { ...payload.payload, authorization: { ...payload.payload.authorization, value: '2 dollars' } },
  }
  assert.equal(await canCollect(env.reader, nonsense, accepted), false)

  // from here on this is what any x402 facilitator does
  const args = collectArgs(payload)
  const before = await balance(SHOP)
  await env.usd.write.transferWithAuthorization(args)
  assert.equal((await balance(SHOP)) - before, 2n * USD)
  await assert.rejects(env.usd.simulate.transferWithAuthorization(args), /authorization is used/)
  assert.equal(await canCollect(env.reader, payload, accepted), false, 'it was collected already')
  const offline = createPublicClient({
    transport: custom({ request: () => Promise.reject(new Error('the connection is gone')) }, { retryCount: 0 }),
  })
  await assert.rejects(canCollect(offline, payload, accepted), /connection is gone/)
  await vault.release(payment.id)
  const tree = await vault.tree()
  assert.equal(tree.reserved, 0n)
  assert.equal(available(tree, 1), 48n * USD)
})

test('what a shop and an agent can find out about a payment, whoever has collected it', async () => {
  const asked = {
    scheme: 'exact',
    network: `eip155:${vault.chainId}`,
    amount: '100000',
    asset: env.usd.address,
    payTo: SHOP,
    maxTimeoutSeconds: 60,
  }
  const expensive = { ...asked, amount: '5000000' }
  const draft = vault.draft(1)
  const make = (amount: bigint, seconds = 60) => {
    const reserved = draft.reserveOneTimePayment(SHOP, amount, env.chain.now + seconds)
    const payment = createPaymentPayload(
      { x402Version: 2, resource: { url: '' }, accepts: [asked] },
      asked,
      vault.address,
      reserved,
    )
    return { reserved, payment }
  }
  const [cheap, other, unused] = [make(100_000n), make(5n * USD), make(USD)]
  assert.equal(await problemWith(env.reader, cheap.payment, asked), 'NotConfirmed')
  assert.equal(await paymentState(vault, cheap.reserved), 'NotReserved')
  await send(draft, agent)
  assert.equal(await problemWith(env.reader, cheap.payment, asked), undefined)
  assert.equal(await problemWith(env.reader, cheap.payment, expensive), 'TooLittle')
  assert.equal(await problemWith(env.reader, cheap.payment, { ...asked, payTo: EMERGENCY_ADDRESS }), 'WrongPayee')
  assert.equal(await problemWith(env.reader, {} as PaymentPayload, asked), 'NotAPayment')
  assert.equal(await paymentState(vault, cheap.reserved), 'Open')
  const since = await env.reader.getBlockNumber({ cacheTime: 0 })
  assert.equal(await findCollection(env.reader, cheap.payment, asked, since), undefined)

  // Not the shop, but somebody else collects the payment, many blocks later. The shop finds it.
  for (let i = 0; i < 120; i++) await env.relayer.sendTransaction({ to: SHOP, value: 0n })
  const collect = async ({ payment }: typeof cheap) =>
    env.reader.waitForTransactionReceipt({ hash: await env.usd.write.transferWithAuthorization(collectArgs(payment)) })
  const [first, second] = [await collect(cheap), await collect(other)]
  const found = await findCollection(env.reader, cheap.payment, asked, since)
  assert.equal(found?.transactionHash, first.transactionHash)
  // A node that is behind says at first that there are no events.
  let questions = 0
  const late = createPublicClient({
    pollingInterval: 1,
    transport: custom({
      request: async ({ method, params }) =>
        method === 'eth_getLogs' && ++questions < 7 ? [] : env.chain.request(method, params ?? []),
    }),
  })
  assert.equal((await findCollection(late, cheap.payment, asked, since))?.transactionHash, first.transactionHash)
  const quick = createPublicClient({ pollingInterval: 1, transport: custom(env.reader) })
  await assert.rejects(findCollection(quick, cheap.payment, asked, first.blockNumber + 1n), /not since block/)
  assert.equal(await problemWith(env.reader, cheap.payment, asked), 'Collected')
  assert.equal(await paymentState(vault, cheap.reserved), 'Collected')

  // A payment for something cheap does not count for something expensive, or for somebody else.
  assert.equal(await findCollection(env.reader, cheap.payment, expensive, since), undefined)
  assert.equal(wasCollected(first, cheap.payment, expensive), false)
  assert.equal(wasCollected(first, cheap.payment, { ...asked, payTo: EMERGENCY_ADDRESS }), false)
  // One transaction can collect both. The buyer can say what they want about the amount of the cheap one.
  const both = { ...first, logs: [...first.logs, ...second.logs] }
  assert.equal(wasCollected(both, cheap.payment, expensive), false)
  assert.equal(wasCollected(both, other.payment, expensive), true)
  assert.equal(wasCollected(both, cheap.payment, asked), true)

  await env.chain.wait(61)
  assert.equal(await problemWith(env.reader, unused.payment, asked), 'Expired')
  assert.equal(await paymentState(vault, unused.reserved), 'Expired')
  await vault.release(unused.reserved.id)
  assert.equal(await paymentState(vault, unused.reserved), 'Released')
})

test('some tokens do not fail if a payment is collected again, but it pays only once', async () => {
  const token = await env.deploy('RepeatDollar')
  const usd = getContract({ address: token, abi: env.usd.abi, client: { public: env.reader, wallet: env.relayer } })
  const own = await Vault.create(env.factory, { ...settings, token }, root.authority, zeroHash, env.reader, env.relayer)
  await usd.write.mint([own.address, 10n * USD])
  await own.recordDeposit()
  const network = `eip155:${own.chainId}`
  const asked = { scheme: 'exact', network, amount: '2000000', asset: token, payTo: SHOP, maxTimeoutSeconds: 60 }
  const draft = own.draft(0)
  const [payment, other] = [1, 2].map(() => {
    const reserved = draft.reserveOneTimePayment(SHOP, 2n * USD, env.chain.now + 60)
    return createPaymentPayload({ x402Version: 2, resource: { url: '' }, accepts: [asked] }, asked, own.address, reserved)
  }) as [PaymentPayload, PaymentPayload]
  await own.send(root, draft)
  assert.equal(await canCollect(env.reader, payment, asked), true)
  const collect = async () =>
    env.reader.waitForTransactionReceipt({ hash: await usd.write.transferWithAuthorization(collectArgs(payment)) })
  const [first, second] = [await collect(), await collect()]
  assert.deepEqual([first.status, second.status], ['success', 'success'])
  assert.equal(await usd.read.balanceOf([SHOP]), 2n * USD)
  assert.equal(wasCollected(first, payment, asked), true)
  assert.equal(wasCollected(second, payment, asked), false, 'this one moved no money')
  assert.equal(wasCollected(first, other, asked), false, 'this is another payment')
  assert.equal(wasCollected(first, payment, { ...asked, asset: env.usd.address }), false, 'this is another token')
  assert.equal(await canCollect(env.reader, payment, asked), false, 'it was collected already')
  assert.equal(await canCollect(env.reader, other, asked), true)
})

test('reservations end, and what nobody collected can be spent again', async () => {
  const draft = vault.draft(1)
  const payments = [60, 60, 3600].map((seconds) => draft.reserveOneTimePayment(SHOP, USD, env.chain.now + seconds))
  await send(draft, agent)
  assert.equal(available(await vault.tree(), 1), 47n * USD)
  const ids = payments.map((p) => p.id)
  await refused(vault.release(...ids), /^NothingToDo$/)
  await env.chain.wait(61)
  await vault.release(...ids) // the third one is still valid and is skipped
  const tree = await vault.tree()
  assert.equal(tree.reserved, USD)
  assert.equal(available(tree, 1), 49n * USD)
  const long = vault.draft(1)
  long.reserveOneTimePayment(SHOP, USD, env.chain.now + settings.maxTerm + 60)
  await refused(send(long, agent), /^TooLong$/)
})

test('what nobody could collect any more is not reserved', async () => {
  const draft = vault.draft(1)
  draft.reserveOneTimePayment(SHOP, USD, env.chain.now + 60)
  const signed = await vault.sign(agent, draft)
  assert.equal(await vault.refusal(signed), undefined)
  await env.chain.wait(61) // the request comes too late
  assert.equal(await vault.refusal(signed), 'AlreadyExpired')
  await refused(send(draft, agent), /^AlreadyExpired$/)
  await refused(reserveStream(8, 3, await vault.now()), /^AlreadyExpired$/)
  assert.equal((await vault.tree()).reserved, 0n)
})

test('a refusal says what is wrong with limits, and names the node that is the reason', async () => {
  const add = (parent: number, floor: bigint) =>
    vault.draft(0).addNode(parent, limits(20n, floor), agent.authority, stopHashOf(vault, parent, newSecret()))
  await send(add(1, 8n), root)
  await refused(send(vault.draft(0).setLimits(1, limits(6n, 7n)), root), /^BadLimits$/)
  await refused(send(vault.draft(0).setLimits(1, limits(50n, 7n)), root), /^ChildFloorsTooHigh 1$/)
  await refused(send(add(1, 3n), root), /^ChildFloorsTooHigh 1$/)
  await vault.stopWithSecret(1, stopSecret)
  // Node 2 was not stopped itself.
  await refused(send(add(2, 0n), root), /^NotActive 1$/)
  await refused(send(vault.draft(2).stopNode(2), agent), /^NotActive 1$/)
})

test('with the precompiles switched off, a node can still be stopped and the owner can still withdraw', async () => {
  env.chain.precompiles = false
  try {
    await refused(send(vault.draft(1).pay(SHOP, USD), agent), /^BadSignature$/)
    await refused(send(vault.draft(0).withdraw(EMERGENCY_ADDRESS, USD), root), /^BadSignature$/)
    await vault.stopWithSecret(1, stopSecret)
    const before = await balance(EMERGENCY_ADDRESS)
    await vault.emergencyWithdraw(emergencySecret)
    assert.equal((await balance(EMERGENCY_ADDRESS)) - before, 500n * USD)
  } finally {
    env.chain.precompiles = true
  }
  await refused(send(vault.draft(1).pay(SHOP, 1n), agent), /^(NotActive 1|NotEnoughFunds)$/)
})

test('creating the same vault twice finds the first one', async () => {
  const again = await Vault.create(env.factory, settings, root.authority, zeroHash, env.reader, env.relayer)
  assert.equal(again.address, vault.address)
  assert.ok(await vault.isGenuine())
  const fake = new Vault(env.factory, env.usd.address, env.reader, env.relayer)
  assert.equal(await fake.isGenuine(), false)
  const old = classical()
  await refused(Vault.create(env.factory, settings, old.authority, zeroHash, env.reader, env.relayer), /^PostQuantumOnly$/)
})

test('an agent that has no money for gas gives its requests to a service', async () => {
  const poor = new Vault(env.factory, vault.address, env.reader)
  assert.equal(poor.chainId, vault.chainId)
  await assert.rejects(poor.recordDeposit(), /has no relayer/)
  assert.equal((await poor.tree()).nodes.length, 2)

  const signed = await poor.sign(agent, [poor.draft(1).pay(SHOP, USD), poor.draft(1).pay(SHOP, 60n * USD)])
  const before = await balance(SHOP)
  const waiting = await poor.outcome(signed)
  // Each part has a reason of its own.
  assert.match(String(waiting[0]!.error), /UnknownOutcome.*deadline: nobody has submitted it yet$/)
  assert.match(String(waiting[1]!.error), /UnknownOutcome.*deadline: OverCap 1$/)
  await vault.submit(requestFromJson(requestToJson(signed))) // this is what the service does
  const [paid, refused] = await poor.outcome(signed)
  assert.equal(paid!.receipt?.status, 'success')
  assert.equal(refused!.refused, 'OverCap')
  assert.equal((await balance(SHOP)) - before, USD)

  // The service has done nothing. After the deadline, it is certain that nothing will happen.
  const forgotten = await poor.sign(agent, poor.draft(1).pay(SHOP, USD))
  assert.ok((await poor.outcome(forgotten))[0]!.error instanceof UnknownOutcome)
  await env.chain.wait(601)
  assert.equal((await poor.outcome(forgotten))[0]!.refused, 'Expired')
  assert.equal((await balance(SHOP)) - before, USD)
})

test('a service does not trust what others send to it', async () => {
  const signed = await vault.sign(agent, vault.draft(1).pay(SHOP, 1n))
  const good = requestToJson(signed)
  assert.deepEqual(requestFromJson(good), signed)
  assert.throws(() => preparedFromJson(good), /signed already/)
  // Whoever checks a request of somebody else has to see that the signature is missing.
  assert.equal(await vault.refusal({ ...signed, signature: '0x' }), 'BadSignature')
  const { request, signature, authorities, since } = signed
  const text = (x: unknown) => JSON.stringify(x, (_, value) => (typeof value === 'bigint' ? `${value}n` : value))
  const bad = [
    'null',
    '{}',
    '[]',
    '7',
    text({ request, signature, since }),
    text({ request, authorities, since }),
    text({ ...signed, authorities: '' }),
    text({ ...signed, authorities: [7] }),
    text({ ...signed, signature: 'nonsense' }),
    text({ ...signed, since: 7 }),
    ...[{ deadline: -1 }, { deadline: 2 ** 50 }, { deadline: 1.5 }, { gas: 7 }, { nonce: 1n << 256n }, { value: '-1n' }].map(
      (x) => text({ ...signed, request: { ...request, ...x } }),
    ),
    ...[{ from: '0x12' }, { to: undefined }, { data: '0x123' }, { data: null }].map((x) =>
      text({ ...signed, request: { ...request, ...x } }),
    ),
  ]
  for (const json of bad) assert.throws(() => requestFromJson(json), /not a (signed )?request/, json.slice(0, 200))
  assert.throws(() => requestFromJson(good.slice(1)), SyntaxError)
  const strange = { signature, authorities, since, request: { ...request, data: '0x12345678' as Hex } }
  assert.throws(() => requestFromJson(requestToJson(strange)), /a call that this program does not know/)
  // Calls inside of calls inside of calls. 100 KB of them would take hundreds of milliseconds.
  const deep = (levels: number): string => {
    let data = encodeFunctionData({ abi: leashAbi, functionName: 'recordDeposit' })
    while (levels-- > 1) data = encodeFunctionData({ abi: leashAbi, functionName: 'multicall', args: [[data]] })
    return requestToJson({ ...signed, request: { ...request, data } })
  }
  assert.equal(requestFromJson(deep(8)).request.nonce, request.nonce)
  assert.throws(() => requestFromJson(deep(9)), /a call that this program does not know/)
  const questions = [
    () => vault.refusal(strange),
    () => vault.submit(strange),
    () => vault.outcome(strange),
    () => vault.find(strange),
  ]
  for (const ask of questions) await assert.rejects(ask, /a call that this program does not know/)
})

test('a node that does not exist is an error', async () => {
  assert.equal((await vault.node(1)).limits.cap, 50n * USD)
  await refused(vault.node(2), /^NoSuchNode 2$/)
  assert.equal((await vault.reservation(zeroHash)).kind, 0)
})

test('the numbers of new nodes are in the receipt', async () => {
  const draft = vault.draft(0)
  for (const cap of [1n, 2n]) draft.addNode(0, limits(cap), agent.authority, stopHashOf(vault, 0, newSecret()))
  const next = await vault.size()
  const receipt = await vault.send(root, draft)
  assert.deepEqual(vault.addedNodes(receipt), [next, next + 1])
  assert.deepEqual(vault.addedNodes(await vault.send(agent, vault.draft(1).pay(SHOP, 1n))), [])
  // One transaction can carry out requests to several vaults.
  const other = await newVault(pad('0x0add'))
  const theirs = await other.send(root, other.draft(0).addNode(0, limits(1n), agent.authority, stopHashOf(other, 0, newSecret())))
  assert.deepEqual(vault.addedNodes({ ...receipt, logs: [...theirs.logs, ...receipt.logs] }), [next, next + 1])
})

test('nobody signs a request with a number that was used', async () => {
  const draft = () => vault.draft(1).pay(SHOP, 1n)
  const { request } = await vault.sign(agent, draft())
  await vault.send(agent, draft())
  await refused(vault.sign(agent, draft(), { nonce: request.nonce }), /^NonceUsed$/)
})

test('several people approve a request on their own computers', async () => {
  const people = [postQuantum(), postQuantum(), classical()] as const
  const [two, any] = [new Group(2, people.slice(0, 2)), new Group(2, people)]
  const own = await Vault.create(env.factory, { ...settings, pqOnly: false }, two.authority, zeroHash, env.reader, env.relayer)
  await env.usd.write.mint([own.address, 10n * USD])
  await own.recordDeposit()
  await own.send(two, own.draft(0).addNode(0, limits(5n), any.authority, stopHashOf(own, 0, newSecret())))

  // Nobody has a key here. Whether the vault would do it is known before anybody has signed.
  const payment = () => own.draft(1).pay(SHOP, 2n * USD)
  const prepared = await own.prepare(any.authority, payment(), { lifetime: 86_400 })
  assert.equal(await own.refusal(prepared), undefined)
  assert.equal(await own.refusal(await own.prepare(any.authority, own.draft(1).pay(SHOP, 6n * USD))), 'OverCap 1')
  assert.equal(await own.refusal(await own.prepare(any.authority, payment(), { nonce: 1n })), 'NonceTooHigh')
  for (const send of [() => own.submit(prepared as SignedRequest), () => own.outcome(prepared as SignedRequest)])
    await assert.rejects(send, /nobody has signed/)

  // Two of them get it as a text, on computers without a connection.
  const { chainId, factory, address } = own
  const approvals: Approval[] = []
  for (const person of [people[2], people[0]]) {
    const received = preparedFromJson(requestToJson(prepared))
    assert.match(explain({ chainId, factory, address }, received.request, { symbol: 'USD', decimals: 6 }).join(), /pays 2 USD/)
    approvals.push(JSON.parse(JSON.stringify(await approve({ chainId, factory, address }, person, received))) as Approval)
  }
  await assert.rejects(withApprovals(own, any.authority, prepared, approvals.slice(0, 1)), /needs 2 signatures/)
  const before = await balance(SHOP)
  const [outcome] = await own.submit(await withApprovals(own, any.authority, prepared, approvals))
  assert.ok(outcome!.receipt)
  assert.equal((await balance(SHOP)) - before, 2n * USD)

  // One key alone, and somebody else's signature.
  const single = await vault.prepare(agent.authority, vault.draft(1).pay(SHOP, 1n))
  const [mine, foreign] = [await approve(vault, agent, single), await approve(vault, people[0], single)]
  await assert.rejects(withApprovals(vault, agent.authority, single, [foreign]), /has not signed/)
  assert.ok((await vault.submit(await withApprovals(vault, agent.authority, single, [foreign, mine])))[0]!.receipt)
})

test('requests can be read by people', async () => {
  const limits = { cap: 5n * USD, floor: USD, expiry: 1_900_000_000 }
  const wallet = classical()
  const draft = vault.draft(0).pay(SHOP, 2_500_000n)
  draft.addNode(0, limits, wallet.authority, zeroHash).addNode(0, limits, agent.authority, zeroHash, 7)
  draft.stopNode(3).setAuthority(1, root.authority)
  draft.reserveStream({ payee: SHOP, price: 3n, expiry: 1_900_000_000, chainLength: 4, treeHeight: 2 })
  const [w, a, r] = [wallet, agent, root].map(account)
  const describe = (data: Hex, authorities?: Hex[], to = vault.address) =>
    explain(vault, { to, data }, { symbol: 'USDT0', decimals: 6 }, authorities).map((line) => line.replaceAll(SHOP, 'SHOP'))
  const rest = `at most 5 USDT0 and at least 1 USDT0 per epoch, until 2030-03-17 17:46 UTC; the secret that stops it has the hash ${zeroHash}`
  const lines = [
    'node 0 pays 2.5 USDT0 to SHOP',
    `add a node under node 0 for a classical key (${w}): ${rest}`,
    `add a node with the number 7 under node 0 for a post-quantum key (${a}): ${rest}`,
    'stop node 3 and everything below it, permanently',
    `give node 1 to a post-quantum key (${r})`,
    'node 0 reserves 0.000048 USDT0 for SHOP: 16 units at 0.000003 USDT0, until 2030-03-17 17:46 UTC',
  ]
  const { request, authorities } = await vault.sign(root, draft)
  assert.deepEqual(describe(request.data, authorities), lines)
  const all = vault.draft(0).withdraw(SHOP, USD).withdrawAll(SHOP)
  assert.deepEqual(describe(all.data), ['withdraw 1 USDT0 to SHOP', 'withdraw all free money to SHOP'])
  const several = dataOf([vault.draft(1).pay(SHOP, 1n), vault.draft(0).stopNode(2).setStopHash(3, zeroHash)], 1_000_000n)
  assert.deepEqual(describe(several), [
    'each of the following on its own, so that some may be skipped:',
    'node 1 pays 0.000001 USDT0 to SHOP',
    `stop node 2 and everything below it, permanently, and stop node 3 from now on only with the secret that has the hash ${zeroHash}`,
  ])
  assert.deepEqual(describe(vault.draft(0).data), ['nothing, but the number of this request is used up'])
  assert.deepEqual(
    describe(
      vault
        .draft(1)
        .pay(SHOP, 12_500_000_500_000n)
        .pay(SHOP, 999n * USD).data,
    ),
    ['node 1 pays 12,500,000.5 USDT0 to SHOP', 'node 1 pays 999 USDT0 to SHOP'],
  )
  assert.deepEqual(describe(vault.draft(0).setAuthority(0, agent.authority).data, [bytesToHex(agent.authority)]), [
    `make a post-quantum key (${a}) the owner of the vault, who can withdraw all free money`,
  ])
  const whole = { to: vault.address, data: vault.draft(1).pay(SHOP, USD).data, deadline: 1_900_000_000 }
  const until = 'this can be carried out until 2030-03-17 17:46 UTC'
  const money = { symbol: 'USDT0', decimals: 6 }
  assert.deepEqual(explain(vault, whole, money).slice(1), [until])
  assert.deepEqual(explain(vault, { ...whole, nonce: 5n }, money).slice(1), [
    `${until}, as number 5 of this account, after all requests with lower numbers`,
  ])
  const [changed] = describe(vault.draft(0).setAuthority(1, root.authority).data)
  assert.ok(isAddressEqual(changed!.replace('give node 1 to the account ', '') as Address, r!))
  assert.deepEqual(describe('0x12345678'), ['something that this program does not know: 0x12345678'])
  assert.deepEqual(describe('0x12345678', [], SHOP), ['call another contract, SHOP, with 0x12345678'])
  const release = encodeFunctionData({ abi: leashAbi, functionName: 'release', args: [zeroHash] })
  assert.deepEqual(describe(release), [`call release(${zeroHash})`])
})
