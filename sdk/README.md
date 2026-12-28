# Programming Guide

The SDK is a TypeScript library for Node 24 or later. It creates vaults, signs and sends requests, and runs both sides of a
stream of small payments. It talks to the chain through [viem](https://viem.sh), and its keys are those of
[Hapteron](https://github.com/hapteron/hapteron).

| Name | What it is |
|---|---|
| `Vault` | One vault: its money, its nodes, and the requests that are sent to it |
| `Draft` | A list of calls that one node makes. All of them happen, or none |
| `BatchSender` | Collects drafts that arrive at the same time and sends them under one signature |
| `Buyer`, `Seller` | The two sides of a stream of small payments |
| `Tree` | The money and all nodes of a vault, read at one block. `available` computes from it what a node can still spend |
| `RefusedByVault` | The error for what the vault refuses, with the reason, such as `OverCap 3` |
| `UnknownOutcome` | The error for a request that others may have, when it is not certain what becomes of it |

The package is not on npm yet. [Build it](../CONTRIBUTING.md), and then install it in another project with `npm install ../leash`.

The examples below belong together. `npm test` runs them as one program, so they are always up to date. They use these names:

- `reader` and `relayer` are a public client and a wallet client of viem. The relayer pays for gas and has no other rights. It must
  not be a smart account: then it would not be certain which of its transactions carried out a request. In one program, the
  transactions of the same relayer wait for each other. Programs that run at the same time need a relayer each.
- `factory` is the address of a `LeashFactory`, and `token` that of a stablecoin with 6 decimals.
- `shop` is the address of a payee, `shopKey` the key of a seller, and `transferWithAuthorization` a call of the token.

There is no factory on a public chain yet. In the folder of this repository, after `npm run build`, this starts a local chain with a
factory and a test token:

```typescript
import { startEnvironment } from './devnet/environment.ts'

const { reader, relayer, factory, usd } = await startEnvironment()
const token = usd.address // money for a vault: await usd.write.mint([vault.address, 500_000_000n])
```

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
vault is enough for all such guarantees at the beginning of the day. What goes beyond its limits is refused. Nothing is sent then, and nothing is
paid for:

```ts
try {
  await vault.send(agent, vault.draft(node).pay(shop, 10_000_000n))
} catch (e) {
  if (!(e instanceof RefusedByVault)) throw e
  console.log(e.message) // OverCap 1
}
```

An agent can add nodes below itself in the same way, with `vault.draft(node).addNode(node, …)`. They all spend from its budget.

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

A floor counts against the budget above it as soon as the node is added, and the floor of a stopped node counts until the end of the
day. So the vault can refuse a new node with `OverCap`, for example if it should replace a stopped one on the same day. Then raise the
cap above it for a moment, in the same draft. On this day, all agents together can then spend more than usual:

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
| `Remote.open(socket, name)` | A key that `hapterond`, the signing process of Hapteron, keeps |
| `new Group(2, [one, other])` | Several keys, of which the given number has to sign. With ML-DSA-65 and SLH-DSA, both would have to be broken |
| `walletKey(account)` | An ordinary wallet, such as an account of viem. Such a node counts as classical |

The chain can check ML-DSA-65, SLH-DSA-SHA2-128s and wallets. A process that keeps a key for requests is started for the domain
`leash` and only needs to sign messages:

```sh
hapteron keygen ml-dsa-65 agent.key
hapterond leash ./sock agent=agent.key:message
```

The requests of one key have numbers and are carried out in this order, one at a time. So programs that work at the same time
should have a key each: with the same key, `send` gives up after five attempts. A node can also belong to an account that calls the
vault itself, without signing requests: see `Vault.call`.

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

To do something else instead, send it with the same number: `vault.send(agent, draft, { nonce: e.signed.request.nonce })`. Only one
of the two can be carried out. Without the number, `send` can take the next one, and then both can happen.

A program that can stop at any time stores the request before it submits it. A request is carried out once, however often it is
submitted:

```ts
const signed = await vault.sign(agent, vault.draft(node).pay(shop, 100_000n))
const stored = requestToJson(signed)
const [first] = await vault.submit(signed)
const [again] = await vault.submit(requestFromJson(stored)) // finds the first transaction
console.log(first!.receipt!.transactionHash === again!.receipt!.transactionHash) // true
```

Anybody can submit a signed request. `explain(vault, signed.request, { symbol: 'USD', decimals: 6 }, signed.authorities)` says in
words what it does, for a person who has to approve it.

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
  canCollect, chooseRequirement, collectArgs, createPaymentPayload, fromHeader, toHeader, wasCollected,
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
if (!(await canCollect(reader, received, asked!))) throw new Error('this payment is not good')
const collecting = await transferWithAuthorization(collectArgs(received)) // a call of the token
const receipt = await reader.waitForTransactionReceipt({ hash: collecting })
if (!wasCollected(receipt, received, asked!)) throw new Error('no money has come') // otherwise deliver

await vault.release(payment.id) // anybody can do this afterwards, or when the reservation has expired
```

This needs a token with EIP-3009 that accepts signatures of contracts (ERC-1271) of any length. If a service collects for the shop,
it has to accept such signatures too.

Some tokens, such as USDG, do not fail if a payment is collected a second time: the transaction succeeds, but no money moves. So do
not deliver only because the transaction has succeeded. Otherwise a buyer can use one payment several times. `wasCollected` looks for
the event `AuthorizationUsed` of the token. A service that collects for the shop has to do the same.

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

// the buyer: money for 64 * 2^10 units at 0.0001 dollars
const seed = newSecret()
const draft = vault.draft(node)
const until = (await vault.now()) + day
const chains = draft.reserveStream({ payee: shop, price: 100n, expiry: until, chainLength: 64, treeHeight: 10, seed })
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
  `buyer.lost` counts this. Above `maxLost`, which is ten windows if you do not set it, the buyer does not begin again. So a
  dishonest seller can get up to `maxLost + window` units without delivering them.
- **Claiming.** Your program has to call `seller.claim` before the reservation expires, because after that the money can go back to
  the buyer. The seller stops delivering four hours before that. The option `seconds` changes this.
- **Length of the chains.** For every link of a chain, a claim costs the seller about 100 gas. So the seller refuses chains of more than
  1,024 links. The option `maxChainLength` changes this.
- **Restarts.** The buyer stores `seed` and `chains.id`, and after every delivery `buyer.received` and `buyer.lost`. If the stored
  numbers are too old, the stream cannot go on. With them, `new HashChains(id, seed, 64, 10)` makes the same chains again, and
  `new Buyer` takes `received` and `lost` as options. The seller stores `seller.records()` after every delivery, and gives it to
  `new Seller`. With old records, it delivers again what was paid only once.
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

The last two numbers are the most that can be spent or reserved in one day, with the limits as they are now. They can be much less than the
caps together, because no node can lose more than its own cap, and what is guaranteed to other nodes stays there, unless they are
stopped. They do not look at how much money the vault has, and at lists of payees. With the key of the owner, all free money can be lost
at once.

## Stopping an Agent

A secret stops a node and everything below it, for good. This needs no signature, so it also works if the owner's key is lost.
What was reserved for a payee before stays reserved.

```ts
await vault.stopWithSecret(node, agentSecret)
```

With the emergency secret, anybody can send all free money to the emergency address. The secret is public after that, so do not use
this vault any more.

```ts
await vault.emergencyWithdraw(emergencySecret)
```

## Lost and Stolen Keys

| | What can happen | What to do |
|---|---|---|
| The key of an agent is lost | The node can do nothing more. Nodes below it can go on | A node above it gives it a new key: `setAuthority` |
| The key of an agent is stolen | The thief can spend its budget, and add nodes below it | Stop the node. A new key would not change the nodes that the thief added |
| The key of the owner is lost | Agents can go on, but nobody can change limits or withdraw | Use the emergency secret |
| The key of the owner is stolen | The thief can withdraw all free money, also after node 0 was stopped | Use the emergency secret at once. Whoever is first gets the money |
| The stop secret of a node is lost | Only the node itself or a node above it can stop it | A node above it sets a new one: `setStopHash` |
| The stop secret of a node is seen by others | Anybody can stop this node | The same |
| The emergency secret is lost | Nothing helps if the owner's key is lost or stolen later | Move the money to a new vault |
| The emergency secret is seen by others | Anybody can send the free money to the emergency address, but nowhere else | Move the money to a new vault |

For node 0, the owner sets a new stop secret.

## Before You Use It

- Use every secret once, for one thing in one vault. Whoever has seen it can use it wherever its hash was used again. Show it only for
  this vault, even if another one has the same hash: anybody can make a vault for your key.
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
