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
  PaymentChecker,
  Reason,
  Refused,
  RefusedByVault,
  Remote,
  Seller,
  Vault,
  available,
  canCollect,
  chooseRequirement,
  collectArgs,
  createPaymentPayload,
  dataOf,
  explain,
  factoryAbi,
  forwarderAbi,
  forwarderOf,
  isPostQuantum,
  isStopSecret,
  leashAbi,
  newSecret,
  placeFor,
  possibleLoss,
  quantumExposure,
  reservationId,
  signersAbi,
  signersOf,
  rootStopHashOf,
  stopHashOf,
  wasCollected,
  type Delivery,
  type PaymentPayload,
  type PaymentRequired,
  type SellerRequirements,
  type SignedRequest,
  type Signer,
  type Tree,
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
  const overtaken = new Vault(env.factory, vault.address, env.reader, {
    ...env.relayer,
    writeContract: async (call: Parameters<typeof env.relayer.writeContract>[0]) => {
      if (taken) await somebody.submit(taken)
      taken = undefined
      return env.relayer.writeContract({ ...call, gas: 9_000_000n })
    },
  } as typeof env.relayer)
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
  const interrupted = new Vault(env.factory, vault.address, env.reader, {
    ...env.relayer,
    writeContract: async (call: Parameters<typeof env.relayer.writeContract>[0]) => {
      if (++sent === 3) throw new Error('the connection is gone')
      return env.relayer.writeContract(call)
    },
  } as typeof env.relayer)
  const before = await balance(SHOP)
  const outcomes = await interrupted.sendAll(key, drafts)
  assert.equal(sent, 3, '50, the large one, and 80')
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
  await refused(seller.claim(vault, chains.id), /^NothingToDo$/)
  await refused(vault.release(chains.id), /^TooEarly/)
  await env.chain.wait(DAY + 1)
  await vault.release(chains.id)
  assert.equal((await vault.reservation(chains.id)).left, 0n)
  await assert.rejects(seller.claim(vault, chains.id), /no such stream/)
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

test('one payment counts once, also in two sessions at the same time', async () => {
  const shop = postQuantum()
  const chains = await reserveStream(8, 3)
  const seller = new Seller(shop, requirements())
  const [one, two] = [1, 2].map(() => new Buyer(vault, agent, shop.authority, chains, { window: 4 })) as [Buyer, Buyer]
  const [sessionOne, sessionTwo] = await Promise.all([startSession(one, seller), startSession(two, seller)])
  sessionOne.receive(one.pay()!)
  sessionTwo.receive(two.pay()!)
  let delivered = 0
  for (const session of [sessionOne, sessionTwo, sessionOne, sessionTwo])
    for (let i = 0; i < 4; i++) delivered += (await session.deliver('x')).length
  assert.equal(delivered, 4)
  assert.equal(sessionTwo.paid, 4)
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
  await refused(last.claim(vault, id), /^NothingToDo$/)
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
  const [changed] = describe(vault.draft(0).setAuthority(1, root.authority).data)
  assert.ok(isAddressEqual(changed!.replace('give node 1 to the account ', '') as Address, r!))
  assert.deepEqual(describe('0x12345678'), ['something that this program does not know: 0x12345678'])
  assert.deepEqual(describe('0x12345678', [], SHOP), ['call another contract, SHOP, with 0x12345678'])
  const release = encodeFunctionData({ abi: leashAbi, functionName: 'release', args: [zeroHash] })
  assert.deepEqual(describe(release), [`call release(${zeroHash})`])
})
