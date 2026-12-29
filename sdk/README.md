# Programming Guide

The SDK is a TypeScript library for Node 24 or later, and for [browsers](#in-a-browser). It creates vaults, signs and sends
requests, and runs both sides of a stream of small payments. It talks to the chain through [viem](https://viem.sh), and its keys
are those of [Hapteron](https://github.com/hapteron/hapteron).

| Name | What it is |
|---|---|
| `Vault` | One vault: its money, its nodes, and the requests that are sent to it |
| `Draft` | A list of calls that one node makes. All of them happen, or none |
| `BatchSender` | Collects drafts that arrive at the same time and sends them under one signature |
| `Buyer`, `Seller` | The two sides of a stream of small payments |
| `Tree` | The money and all nodes of a vault, read at one block. `available` computes from it what a node can still spend |
| `RefusedByVault` | The error for what the vault refuses, with the [reason](#what-the-errors-mean), such as `OverCap 3` |
| `UnknownOutcome` | The error for a request that others may have, when it is not certain what becomes of it |
| `SessionError` | The error for a stream that cannot begin or go on, with the reason |

The package is not on npm yet. [Build it](../CONTRIBUTING.md), and then install it in another project with `npm install ../leash`.

The examples below belong together. `npm test` runs them as one program, so they are always up to date. They use these names:

- `reader` and `relayer` are a public client and a wallet client of viem. The relayer pays for gas and has no other rights. It must
  not be a smart account: then it would not be certain which of its transactions carried out a request. The transactions of one
  relayer wait for each other. Programs that run at the same time can share one, but it is faster if each has its own.
- Behind the address of a public node there are often several nodes, and some get each block a second later. So wait for
  transactions of your own, such as a deposit, with `vault.reader`: its answers are never older than a transaction whose receipt
  it has seen. A program without a vault, such as a shop, gets such a reader with `upToDate(reader)`. What another program did in
  the last seconds can still be missing. If something is refused because of that, nothing was sent, and you can try it again. This
  does not hold for [events](#keeping-books).
- `factory` is the address of a `LeashFactory`, and `token` that of a stablecoin with 6 decimals.
- `shop` is the address of a payee, and `shopKey` the key of a seller.

There is a factory on the testnet of X Layer. Its [faucet](https://web3.okx.com/xlayer/faucet) gives OKB for gas, and test coins:

```typescript
import { createPublicClient, createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { xLayerTestnet as chain } from 'viem/chains'

const transport = http('https://testrpc.xlayer.tech/terigon')
const reader = createPublicClient({ chain, transport, pollingInterval: 1_000 }) // there is a block every second
const relayer = createWalletClient({ chain, transport, account: privateKeyToAccount(privateKey) })
const factory = '0xdb1de0a8e9cd2749ea723f0accffcd600b91b3f0'
const token = '0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c' // USDT
```

In the folder of this repository, after `npm run build`, this starts a local chain with a factory and a test token:

```typescript
import { startEnvironment } from './devnet/environment.ts'

const { reader, relayer, factory, usd } = await startEnvironment()
const token = usd.address // money for a vault: await usd.write.mint([vault.address, 500_000_000n])
```

This chain makes a block only for a transaction, or if you call `chain.wait(seconds)`. Until then, its contracts do not see that
time goes on.

## A Vault and an Agent

```ts
import {
  Algorithm, Key, RefusedByVault, Vault, emergencyHashOf, isStopSecret, newSecret, rootStopHashOf, stopHashOf,
} from 'leash'
import { zeroHash } from 'viem'

const [owner, agent] = [Key.generate(Algorithm.ML_DSA_65), Key.generate(Algorithm.ML_DSA_65)]
const [stopSecret, emergencySecret] = [newSecret(), newSecret()]
const day = 86_400
const now = Math.floor(Date.now() / 1000)

const settings = {
  token, //                     the only token that budgets are counted in
  emergencyAddress, //          where the money goes in an emergency. This can never be changed. It can be another vault
  period: day, //               budgets start again every day, at midnight UTC
  maxTerm: 7 * day, //          the longest time for which money can be reserved
  maxDepth: 4, //               how many levels there can be below the owner
  pqOnly: true, //              every node needs a post-quantum key
  cap: 100_000_000n, //         100 dollars a day for all agents together
  expiry: now + 365 * day, //   after that, no agent can pay until the owner sets a later time
  stopHash: rootStopHashOf(stopSecret), //            whoever knows this secret can stop all payments for good
  emergencyHash: emergencyHashOf(emergencySecret), // whoever knows this secret can send the money to `emergencyAddress`
}
// With another number instead of `zeroHash`, the same owner and settings give another vault.
const vault = await Vault.create(factory, settings, owner.authority, zeroHash, reader, relayer)

// Does the chain accept the owner's signature? Ask before any money goes in. This sends nothing.
const problem = await vault.refusal(await vault.sign(owner, vault.draft(0)))
if (problem) throw new Error(problem)
```

Money goes in with an ordinary transfer to `vault.address`. Then anybody can record it, and the owner, who is node 0, adds an
agent:

```ts
await vault.recordDeposit()

const agentSecret = newSecret()
const node = await vault.size() // the number that the new node will get
const limits = { cap: 10_000_000n, floor: 2_000_000n, expiry: now + 30 * day }
await vault.send(owner, vault.draft(0).addNode(0, limits, agent.authority, stopHashOf(vault, 0, agentSecret), node))
console.log(isStopSecret(await vault.tree(), node, agentSecret)) // true: this secret stops the agent

await vault.send(agent, vault.draft(node).pay(shop, 250_000n))
```

The hash of the stop secret is made for this vault and for the number of the node above, here 0. For another vault or with another
number the secret would not work, so check it once, as above.

The agent can spend 10 dollars a day, and 2 of them are guaranteed, whatever the other agents spend, if the free money in the
vault is enough for all such guarantees at the beginning of the day. What goes beyond its limits is refused. Nothing is sent then,
and nothing is paid for:

```ts
try {
  await vault.send(agent, vault.draft(node).pay(shop, 10_000_000n))
} catch (e) {
  if (!(e instanceof RefusedByVault)) throw e
  console.log(e.message) // OverCap 1
}
```

An agent can add nodes below itself in the same way, with `vault.draft(node).addNode(node, …)`. They all spend from its budget. If
several programs add nodes at the same time, leave out the number of the new node. Then `vault.addedNodes(receipt)` says which one
it got.

## Changing a Vault

These are calls of a `Draft` of a node above, such as `vault.draft(0)`. Only the owner can change node 0.

| Call | What it does |
|---|---|
| `setLimits(node, limits)` | Sets a new cap, floor and expiry. For node 0, floor and cap have to be the same |
| `setAuthority(node, key.authority)` | Sets a new key |
| `setStopHash(node, stopHashOf(vault, parent, secret))` | Sets a new secret that stops the node. `parent` is the node above it. For node 0, use `rootStopHashOf(secret)` |
| `restrictPayees(node, true)`, `allowPayee(node, payee)` | The node and everything below it can pay only the payees on its list. Without this, they can pay anybody |
| `stopNode(node)` | Stops the node and everything below it, without the secret |
| `withdraw(to, amount)` | Takes out this amount. Only for the owner. The vault refuses it if less is free, for example because an agent has just paid |
| `withdrawAll(to)` | Takes out all free money, however much that is. What an agent has just reserved is not free, so stop the agents in the same draft |

Of the calls in one draft, all happen or none. To change the limits of several nodes, send a draft for each of them with `sendAll`.
In one draft, no limit would change if one of these nodes has just stopped itself.

A floor counts against the budget above it as soon as the node is added, and the floor of a stopped node counts until the end of
the day. So before you stop a node to replace it, or because its work is done, set its floor to 0 in the same draft. If there are
nodes with floors below it, begin with the lowest ones:

```typescript
vault.draft(0).setLimits(node, { ...limits, floor: 0n }).stopNode(node).addNode(0, limits, other.authority, stopHashOf(vault, 0, secret))
```

If the node was stopped already, its limits cannot be changed any more, and the vault can refuse the new one with `OverCap`. Then
raise the cap above it for a moment. On this day, all agents together can then spend more than usual:

```typescript
const draft = vault.draft(0)
draft.setLimits(0, { cap: 110_000_000n, floor: 110_000_000n, expiry })
draft.addNode(0, limits, agent.authority, stopHashOf(vault, 0, secret))
draft.setLimits(0, { cap: 100_000_000n, floor: 100_000_000n, expiry }) // as before
```

## Keys

Keep the private keys and the secrets in a safe place. Only the public keys and the hashes of the secrets are stored on the
chain.

| | |
|---|---|
| `new Key(algorithm, privateKey)` | A key in this program. `Key.newPrivate(algorithm)` makes the private key |
| `Remote.open(socket, name)` | A key that `hapterond`, the signing process of Hapteron, keeps. It makes a signature for each request and no lists, because contracts cannot check those. `Remote` comes from `leash/remote`, because it needs Node |
| `new Group(2, [one, other])` | Several keys, of which the given number has to sign. With ML-DSA-65 and SLH-DSA, both would have to be broken |
| `walletKey(account)` | An ordinary wallet, such as an account of viem. Such a node counts as classical |

The chain can check ML-DSA-65, SLH-DSA-SHA2-128s and wallets. A process that keeps a key for requests is started for the domain
`leash` and only needs to sign messages:

```sh
hapteron keygen ml-dsa-65 agent.key
hapterond leash ./sock agent=agent.key:message
```

The requests of one key have numbers and are carried out in this order, one at a time. If several programs pay with the same key
at the same time, only one of them gets each number, and the others sign again. This works, but it is slow, so it is better if
each has a key. A node can also belong to an account that calls the vault itself, without signing requests: see `Vault.call`.

If only one program should have a key, the numbers show whether somebody else uses it too, also while all payments of this program
succeed:

```ts
const account = (await vault.node(node)).authority
const before = await vault.nonceOf(account) // so many requests with this key were carried out, in all vaults
await vault.send(agent, vault.draft(node).pay(shop, 100_000n))
console.log((await vault.nonceOf(account)) - before) // 1n: if it is more, somebody else has the key
```

## Several Payments with One Signature

If several nodes belong to the same key, one signature is enough for all their drafts. Each draft is carried out or refused on
its own. Whoever steals this key has the budgets of all these nodes.

```ts
import { BatchSender } from 'leash'

const outcomes = await vault.sendAll(agent, [
  vault.draft(node).pay(shop, 100_000n),
  vault.draft(node).pay(shop, 50_000_000n),
])
console.log(outcomes.map((o) => (o.receipt ? 'paid' : (o.refused ?? 'not known')))) // [ 'paid', 'OverCap' ]

const sender = new BatchSender(vault, agent)
await Promise.all([1n, 2n, 3n].map((amount) => sender.send(vault.draft(node).pay(shop, amount))))
```

One relayer gets one or two transactions into each block of X Layer, and there is a block every second. If this is not enough, use
several relayers, each with agents that have keys of their own. A payment also takes about 14 questions to the node, and the
public one allows 100 a second. `sendAll` and `BatchSender` put up to 100 payments into one transaction, and then they share these
questions too. The limit of X Layer, 128 KB for a transaction, is reached at about 660 payments.

## What the Errors Mean

`RefusedByVault` and `UnknownOutcome` have a `reason`, and an outcome of `sendAll` has the same words in `refused`:

| `reason` | What to do |
|---|---|
| `OverCap 3` | The budget of node 3 is not enough for this today. It begins again with the next period |
| `NotEnoughFunds` | There is not enough free money in the vault, or it is guaranteed to others |
| `NotActive 3` | Node 3 was stopped or has expired. This can be a node above the one that pays or is changed |
| `PayeeNotAllowed 3 0x…` | Node 3, and all nodes below it, can pay only the payees on its list |
| `OtherNumber 7` | Another node was added first, and the next one gets the number 7 |
| `BadLimits` | The floor is above the cap. For node 0, floor and cap have to be the same |
| `ChildFloorsTooHigh 3` | The floors of the nodes directly below node 3 would add up to more than its own floor. Lower one of them first |
| `AlreadyExpired` | The reservation would have expired before it is made, for example because the request came too late. Make a new one, with a time from `await vault.now()` |
| `NonceUsed`, `Expired` | This request will never be carried out. Sign a new one. If another program with the same key has used the number, `send` has already tried this 20 times. If there should be no other program, [somebody else has the key](#keys) |
| `NoSuchNode`, `NoSuchSigner`, `NonceTooHigh` | If this was made a moment ago, the node of the chain does not know it yet. Try again after a second |
| `TooLittleGas` | Sign with more `gas`, or fewer drafts |
| `OtherAuthority 3`, `BadSignature` | This key does not belong to node 3, or the vault does not know this kind of signature |
| `Error`, `ERC20InvalidReceiver`, and others that begin with `ERC20` | The token refuses the payment, for example because the payee is blocked |

All others say that the draft itself is wrong, and it will be refused again. If `send`, `sendAll` or `resume` fail with any other
error, such as one of viem because there is no connection, nothing was sent. Such an error can contain the address of the node, so
do not show it to others if there is a secret in it.

## If It Is Not Known What Happened

When the connection breaks after a request was sent, the payment may have been made, or may still be made until the deadline of
the request, ten minutes after it was signed. Then `send` throws an `UnknownOutcome`, and `sendAll` puts it into the `error` of an
outcome. Give it to `resume`, as often as you like. This finds the payment, or makes it if it was not made yet:

```ts
import { UnknownOutcome, requestFromJson, requestToJson } from 'leash'

try {
  await vault.send(agent, vault.draft(node).pay(shop, 100_000n))
} catch (e) {
  if (!(e instanceof UnknownOutcome)) throw e
  await vault.resume(e)
}
```

This can also happen without any problem of the connection. If two agents share a budget and pay at the same moment, both requests
are sent, and the vault refuses the second one. Until its deadline, anybody who has seen it could submit it again, for example on
the next day, when there is a new budget. So this is an `UnknownOutcome` too, with the `reason` `OverCap`, and `resume` throws it
again until the deadline. `vault.cancel(agent, e)` ends this at once: it uses up the number of the request, and returns the
receipt if the payment was made before after all. Otherwise it will never be made.

To do something else instead, you can also send this with the same number: `vault.send(agent, draft, { nonce:
e.signed.request.nonce })`. Only one of the two can be carried out. Without the number, `send` can take the next one, and then
both can happen.

A program that can stop at any time stores the request before it submits it. A request is carried out once, however often it is
submitted:

```ts
const signed = await vault.sign(agent, vault.draft(node).pay(shop, 100_000n))
const stored = requestToJson(signed)
const [first] = await vault.submit(signed)
const [again] = await vault.submit(requestFromJson(stored)) // finds the first transaction
console.log(first!.receipt!.transactionHash === again!.receipt!.transactionHash) // true
```

This works for many drafts too: `vault.sign(agent, drafts)` takes a list, and `submit` has one outcome for each. `sendAll` and
`BatchSender` sign for themselves, so what they were doing when the program stopped is not stored. After a restart, do not go on
with an old copy of what was stored: it does not have the last payments, and they would be made again.
`vault.nonceOf(accountOf(signersOf(vault), agent.authority))` says how many requests of this key were carried out. If your program
knows of fewer, something is missing.

## Requests through a Service

Anybody can submit a signed request, so an agent needs no money for gas if a service does this for it. The agent makes a `Vault`
without a relayer, which can do everything except send transactions, and gives the text of the request to the service:

```ts
const poor = new Vault(factory, vault.address, reader)
const request = await poor.sign(agent, poor.draft(node).pay(shop, 100_000n))

// the service
const theirRequest = requestFromJson(requestToJson(request)) // throws an error if this is something else
const problems = await vault.refusal(theirRequest) // sends nothing
if (!problems) await vault.submit(theirRequest)

// the agent
const [outcome] = await poor.outcome(request)
console.log(outcome!.receipt!.status) // success
```

- **The agent** does not have to trust the service, but only what `outcome` says. Until the deadline, a request that was not
  carried out is an `UnknownOutcome`, because the service can still submit it. `cancel` ends this, with a relayer, or through
  another service: sign an empty draft with the same `nonce`. After the deadline, the answer is `Expired`. Before that, do not
  sign the same payment again with another number.
- If a service carries out a request with a contract of its own, nothing on the chain shows that it was this one. Then the outcome
  stays unknown, and the error names the `transaction`. If the agent has signed only one request with this number, it was carried
  out there.
- **The service** pays for the gas. It should limit how much data, gas and calls a request can have, and how many requests of an
  account wait at the same time. New keys cost it up to 513,000 gas each: they are in `authorities`. A request that was good when
  `refusal` looked at it can still fail, for example because its number was used in the meantime. This costs the service the gas,
  so it should not go on to take requests from accounts with which this happens again and again.

## When People Have to Approve It

A request can be prepared by one program, signed by people on their own computers, and submitted by another program. `refusal`
says whether the vault would carry it out before anybody has signed, and `explain` says in words what it does. Those who sign need
no connection:

```ts
import { Group, approve, explain, preparedFromJson, withApprovals } from 'leash'

const people = [Key.generate(Algorithm.ML_DSA_65), Key.generate(Algorithm.ML_DSA_65), Key.generate(Algorithm.ML_DSA_65)]
const board = new Group(2, people).authority // two of these three have to sign
const theirs = vault.addedNodes(await vault.send(owner, vault.draft(0).addNode(0, limits, board, stopHashOf(vault, 0, newSecret()))))[0]!

const prepared = await vault.prepare(board, vault.draft(theirs).pay(shop, 1_000_000n), { lifetime: day })
if (await vault.refusal(prepared)) throw new Error('nobody has to sign this')
const text = requestToJson(prepared) // send this to the people

const approvals = []
for (const person of people.slice(1)) {
  const received = preparedFromJson(text)
  console.log(explain(vault, received.request, { symbol: 'USD', decimals: 6 }, received.authorities)[0]) // node 2 pays 1 USD to 0x5409…
  approvals.push(await approve(vault, person, received))
}
await vault.submit(await withApprovals(vault, board, prepared, approvals))
```

The requests of one node have numbers and are carried out in this order. If people say no to one of them, the later ones have to
wait for its number: `cancel` needs their signatures too, so prepare an empty draft with the same `nonce` for them.

## One-Time Payments for x402

A shop that accepts x402 with the scheme `exact` gets a payment in the usual format. Only the signature is different: it contains
a secret that is good for this payment only, and the vault confirms it. The agent first reserves the money on the chain.

```mermaid
%%{init: {"sequence": {"mirrorActors": false}}}%%
sequenceDiagram
    participant A as Agent
    participant S as Shop
    participant T as Token
    participant V as Vault
    A->>S: request
    S->>A: status 402, with the price
    A->>V: reserve the money, with a signature
    A->>S: request again, with the payment in a header
    S->>T: transferWithAuthorization
    T->>V: is this payment right? (ERC-1271)
    V->>T: yes
    T->>S: the money
    S->>A: what was bought
```

```ts
import {
  chooseRequirement, collectArgs, createPaymentPayload, fromHeader, paymentAbi, paymentState, problemWith, toHeader, wasCollected,
  type PaymentPayload, type PaymentRequired,
} from 'leash'

// what the shop answered with the status 402, in the header HEADERS.required
const required: PaymentRequired = {
  x402Version: 2,
  resource: { url: 'https://shop.example/report' },
  accepts: [{ scheme: 'exact', network: `eip155:${vault.chainId}`, amount: '500000', asset: token, payTo: shop, maxTimeoutSeconds: 600 }],
}
const accepted = chooseRequirement(required, vault, token) // on the chain of this vault, and in its token
const order = vault.draft(node)
const expiry = (await vault.now()) + accepted.maxTimeoutSeconds
const payment = order.reserveOneTimePayment(accepted.payTo, BigInt(accepted.amount), expiry)
await vault.send(agent, order)
const header = toHeader(createPaymentPayload(required, accepted, vault.address, payment)) // for the header HEADERS.payment

// The shop, or a service that collects for it. What the payment should be comes from the shop itself, not from the buyer.
const [asked] = required.accepts
const received = fromHeader<PaymentPayload>(header)
const wrong = await problemWith(reader, received, asked!)
if (wrong) throw new Error(wrong)
const collect = { address: token, abi: paymentAbi, functionName: 'transferWithAuthorization', args: collectArgs(received) } as const
const receipt = await reader.waitForTransactionReceipt({ hash: await relayer.writeContract(collect) })
if (!wasCollected(receipt, received, asked!)) throw new Error('no money has come') // otherwise deliver
console.log(await paymentState(vault, payment)) // Collected

await vault.release(payment.id) // anybody can do this afterwards, or when the reservation has expired
```

This needs a token with EIP-3009 that accepts signatures of contracts (ERC-1271) of any length. If a service collects for the shop,
it has to accept such signatures too.

If the agent has reserved the money just now, the node that the shop asks may not know it yet. Then `problemWith` says
`NotConfirmed`, and the shop should ask again for some seconds before it refuses the payment. With any other answer, this does not
help.

Some tokens, such as USDG, do not fail if a payment is collected a second time: the transaction succeeds, but no money moves. So
do not deliver only because the transaction has succeeded. Otherwise a buyer can use one payment several times. `wasCollected`
looks at the events of the token, and at who got how much. A service that collects for the shop has to do the same.

The money can also come without the shop noticing it. Its program can stop before it sees the receipt, and anybody who has seen a
payment can collect it for the shop. Then collecting it again fails, although the buyer has paid. So that nobody pays for nothing,
a shop

- stores each payment, with what was ordered, before it collects it,
- asks `findCollection(reader, received, asked, block)` after a restart, and if `problemWith` says `Collected`. This finds the
  transaction that has collected it, whoever sent it. `block` is one from before the payment arrived,
- delivers once for each `authorization.nonce`, and gives the same answer again if the same payment comes again.

If the agent has got nothing for its payment, it asks `paymentState` before it pays again. As long as this says `Open`, the shop
can still collect the money. When it says `Expired`, `release` makes the money free again.

## Streams of Small Payments

For many small payments to the same seller, such as one for each answer of a service, the agent reserves money for a stream.
Both sides sign at the beginning. After that, a payment is one hash, and there is one transaction at the end.

```mermaid
%%{init: {"sequence": {"mirrorActors": false}}}%%
sequenceDiagram
    participant B as Buyer
    participant S as Seller
    participant V as Vault
    B->>V: reserve the money, with a signature
    B->>S: request, signed
    S->>B: reply, signed
    B->>S: begin, signed
    loop for every unit
        B->>S: one hash
        S->>B: one answer
    end
    S->>V: claim all of it, with the last hash
```

```ts
import { Buyer, Seller } from 'leash'

// the buyer: money for at least 60,000 units at 0.0001 dollars
const seed = newSecret()
const draft = vault.draft(node)
const until = (await vault.now()) + day
const chains = draft.reserveStream({ payee: shop, price: 100n, expiry: until, units: 60_000, seed })
console.log(chains.units) // 60160  not every number is possible, but one that is at most 1% higher
await vault.send(agent, draft)
const buyer = new Buyer(vault, agent, shopKey.authority, chains, { window: 5 })

// the seller: which streams it accepts
const seller = new Seller(shopKey, { factory, token, payee: shop, price: 100n })

// three messages to begin, over a connection that keeps their order, such as a WebSocket
const session = await seller.accept(vault, await buyer.request())
session.begin(await buyer.begin(session.reply))

// the buyer pays up to five units ahead, and the seller delivers what was paid
for (let i = 0; i < 100; i++) {
  const paid = buyer.pay()
  if (paid) session.receive(paid)
  for (const frame of await session.deliver(`answer ${i}`)) buyer.receive(frame)
}
console.log(session.paid, session.delivered) // 104 100

await seller.claim(vault, chains.id)
```

The two sides are usually separate programs. The buyer then also sends the address of the vault, and the seller makes its own
`new Vault(factory, address, reader, relayer)`, with the factory that it trusts. Payments and deliveries are encrypted. The three
messages at the beginning are not: they show the reservation and the public keys of both sides.

- **Risk.** Whoever stops early gains at most `window` units. When a connection breaks, what was on its way counts as delivered.
  `buyer.lost` counts this. If it gets higher than `maxLost`, the buyer does not begin again. If you do not set it, this is ten
  windows and one of a hundred units that arrived. So a dishonest seller can get up to `maxLost + window` units without delivering
  them.
- **Claiming.** Your program has to call `seller.claim` before the reservation expires, because after that the money can go back
  to the buyer. The seller stops delivering four hours before that. The option `seconds` changes this. A claim can be repeated: if
  there is nothing new, nothing is sent.
- **What is left.** Units that the buyer does not use stay reserved, and count against the budget of the day on which they were
  reserved, until the stream expires. When it is no longer needed, the seller should give them back before: `seller.end(vault,
  id)` claims what was paid and releases the rest. Only the payee can do this, so the relayer of this `vault` has to be the
  account of the payee.
- **New connections.** When a connection breaks, both sides begin again with `request`, `accept` and `begin`. Only the last
  connection of a stream goes on. On all others, the seller gets a `SessionError` with the reason `BeginAgain`, and should close
  them. If the buyer hears nothing for some time, it should connect again.
- **Errors.** The `reason` of a `SessionError` is `NotFound` (there is no such stream, or nothing is left in it), `NotAccepted`
  (the seller requires something else), `ExpiresSoon` (claim now), `TooMuchLost` (see above), `BeginAgain` or `Dishonest` (the
  other side says something that cannot be true). After the first four, the buyer needs another stream.
- **Length of the chains.** For every link of a chain, a claim costs the seller about 100 gas. So the seller refuses chains of
  more than 1,024 links. The option `maxChainLength` changes this. With `units`, a chain has up to 256 links. `chainLength` and
  `treeHeight` set the form themselves, for `chainLength * 2^treeHeight` units.
- **Restarts.** The buyer stores `seed`, `chains.id`, `chains.chainLength` and `chains.treeHeight`, and after every delivery
  `buyer.received` and `buyer.lost`. If the stored numbers are too old, the stream cannot go on. With them, `new HashChains(id,
  seed, chainLength, treeHeight)` makes the same chains again, and `new Buyer` takes `received` and `lost` as options. The seller
  stores `seller.record(id)` after every delivery, and gives a list of `[id, record]` to `new Seller`. With old records, it
  delivers again what was paid only once. After `end`, a record is not needed any more.
- **Several sellers.** Two programs that do not share their records need different payee addresses. Otherwise a buyer can use the
  same payment for both.
- **Keys in another process.** Both sides sign the beginning of a stream for the domain of the vault, with its address in small
  letters. This needs a second process: `hapterond leash:eip155:<chain>:<vault> ./stream-sock agent=agent.key:invite,open`. A
  seller also needs `checkpoint`.

## Reading the Tree

```ts
import { available, possibleLoss, quantumExposure } from 'leash'

const tree = await vault.tree()
console.log(available(tree, node)) // what this node can spend now
const { authority } = tree.nodes[node]!
console.log(possibleLoss(tree, (n) => n.authority === authority)) // 10000000n  the most that can be lost per day if its key is stolen
console.log(quantumExposure(tree)) // 0n  the most that can be lost per day if signatures of wallets can be forged
```

`vault.node(node)` reads a single node, and throws an error if there is none. `vault.reservation(id)` reads a reservation. If
there is none, its `kind` is 0.

The last two numbers are the most that can be spent or reserved in one day, with the limits as they are now. They can be much less
than the caps together, because no node can lose more than its own cap, and what is guaranteed to other nodes stays there, unless
they are stopped. They do not look at how much money the vault has, and at lists of payees. With the key of the owner, all free
money can be lost at once.

A program that only reads needs no `Vault`, and so no relayer: `readTree(upToDate(reader), { chainId, factory, address })`.

## Keeping Books

The vault emits an event for everything that it does. These are the ones about money:

| Event | When |
|---|---|
| `DepositRecorded(amount)` | Money that has come in was recorded |
| `Paid(node, payee, amount)` | A node has paid |
| `Reserved(id, node, payee, amount, expiry, kind)` | A node has reserved money for a one-time payment (`kind` 1) or a stream (`kind` 2) |
| `Claimed(id, payee, amount)` | For a stream, the payee has got this amount now. For a one-time payment, the money has moved before: see below |
| `Released(id, node, amount)` | What was left of a reservation is free again |
| `Withdrawn(to, amount)`, `EmergencyWithdrawal(amount)` | Free money was taken out |

A shop collects a one-time payment at the token, and the vault does not notice it. The payment was made when the token emitted
`AuthorizationUsed(vault, id)`. `Claimed` for the same `id` comes when somebody calls `release`, maybe weeks later, so do not
count it a second time.

Read events only up to some blocks before the last one. A node that is behind does not say so, but answers that there are no
events, and a program that goes on from there never sees them. `vault.tree()` says how much money there is, so compare the sum of
the events with it from time to time.

## Stopping an Agent

A secret stops a node and everything below it, for good. This needs no signature, so it also works if the owner's key is lost.
What was reserved for a payee before stays reserved.

```ts
await vault.stopWithSecret(node, agentSecret)
```

With the emergency secret, anybody can send all free money to the emergency address. The secret is public after that, so do not use
this vault any more. This succeeds even if nothing is left, so look at the amount in the event `EmergencyWithdrawal`.

```ts
await vault.emergencyWithdraw(emergencySecret)
```

## Lost and Stolen Keys

| | What can happen | What to do |
|---|---|---|
| The key of an agent is lost | The node can do nothing more. Nodes below it can go on | A node above it gives it a new key: `setAuthority` |
| The key of an agent is stolen | The thief can spend its budget, and add nodes below it. They can use up numbers, so that the agent has to try again and again, and sign requests that are carried out later. [The numbers show this](#keys) | Stop the node. A new key would not change the nodes that the thief added |
| The key of the owner is lost | Agents can go on, but nobody can change limits or withdraw | Use the emergency secret |
| The key of the owner is stolen | The thief can withdraw all free money, also after node 0 was stopped | Use the emergency secret at once. Whoever is first gets the money |
| The stop secret of a node is lost | Only the node itself or a node above it can stop it | A node above it sets a new one: `setStopHash` |
| The stop secret of a node is seen by others | Anybody can stop this node | The same |
| The emergency secret is lost | Nothing helps if the owner's key is lost or stolen later | Move the money to a new vault |
| The emergency secret is seen by others | Anybody can send the free money to the emergency address, but nowhere else | Move the money to a new vault |

For node 0, the owner sets a new stop secret.

## In a Browser

The SDK works in browsers too, with `Key` and with wallets, but without `leash/remote`. It loads the file `hapteron.wasm` from
beside its own code. A bundler does not know this, so copy `node_modules/hapteron/dist/hapteron.wasm` to the place of the bundle.
The server has to send it with the type `application/wasm`. SLH-DSA takes about a third of a second for a signature on a fast
computer and several times longer on others, and the page does not react meanwhile. So sign with it in a worker.

## Before You Use It

- Use every secret once, for one thing in one vault. Whoever has seen it can use it wherever its hash was used again. Show it only
  for this vault, even if another one has the same hash: anybody can make a vault for your key.
- If a request adds a node and other calls in it name this node, pass its number to `addNode`. If somebody else adds a node in
  the meantime, the request is refused instead of changing the wrong node. With a stolen key, somebody could cause this again and
  again. Then stop the node with this key first, in a request of its own.
- A node can pass its floor on to nodes that it adds. Then nobody can lower its floor below theirs. If you do not trust it any more,
  stop it.
- Whoever submits requests of others pays for the gas, and up to 513,000 gas more for every new key in `signed.authorities`.
  `Vault.refusal` does not warn about this. Look at the list before you submit.
- A key signs requests for the domain `leash`. Do not let it sign 32 bytes for this domain that somebody else has chosen: they
  could be the hash of a request.

[What Is Guaranteed and What Is Not](../contracts/README.md#what-is-guaranteed) is about the contracts.
