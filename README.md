![Leash: budgets for AI agents, with post-quantum keys. The word is written as one strand of seaweed that holds to a rock.](.github/images/header.webp)

LEASH sets budgets for AI agents that pay on their own. An owner puts stablecoins into a vault and gives every agent a limit for
each day, and an agent can give a part of its budget to other agents below it. A contract for X Layer, a layer 2 of Ethereum that can
check post-quantum signatures, enforces the limits: neither an agent, nor the program it runs in, nor whoever sends its transactions
can spend more.

LEASH has not been released yet, it is not deployed on any public chain, and no third party has audited it. See
[what was checked and what was not](#what-was-checked).

## Every payment stays within every limit above it

![An owner with a limit of 100 dollars a day has three agents: Research with 30, Purchasing with 40 and Support with 20. Each of them has agents below it. The blades of a seaweed show them, each as wide as its limit, with one line for every dollar that was spent. Four golden lines run from Crawler through Research to the owner. Fifteen red lines from Buyer 2 end where Purchasing begins. Support is cut off.](.github/images/budgets.webp)

Crawler pays 4 dollars, which fit into its own limit, into that of Research and into that of the owner. Buyer 2 asks for 15. This is
less than its own limit, but Purchasing has only 12 left, so the contract refuses it. Support was stopped with a secret. This needs no
signature, nobody can undo it, and nothing below Support can pay any more.

The limits of several agents may add up to more than the limit above them, because not all of them spend everything on the same day.
An agent can also be guaranteed a part of the budget above it, which the others cannot use up.

## How a payment is made

![1. The agent signs with a post-quantum key or an ordinary wallet. 2. Anybody sends the request and pays the gas, but cannot change anything. 3. The contracts check the signature, the payee and every limit above. 4. The shop is paid in stablecoins, directly or as an x402 payment.](.github/images/way.webp)

```typescript
// 10 dollars a day, and 2 of them are guaranteed
const limits = { cap: 10_000_000n, floor: 2_000_000n, expiry: now + 30 * day }
const draft = vault.draft(0).addNode(0, limits, agent.authority, hashOf(agentSecret), node)
await vault.send(owner, draft)

await vault.send(agent, vault.draft(node).pay(shop, 250_000n)) // 0.25 dollars
await vault.send(agent, vault.draft(node).pay(shop, 10_000_000n)) // refused: OverCap 1
```

Keys come from [Hapteron](https://github.com/hapteron/hapteron) and can be kept in another process. Agents can pay shops that accept
[x402](https://www.x402.org), if the token and the service that collects for the shop accept signatures of contracts (ERC-1271). If
the signatures of ordinary wallets can be forged one day, the loss per day is limited to the budgets of the agents that use them.

## What a payment costs

![Six seaweeds, as high as the gas of one payment: 96,000 for an ordinary wallet, 161,000 for one agent with ML-DSA-65, 96,000 if 2 agents share one signature, 41,000 for 10 agents, 30,000 for 50 agents, and 0.28 in a stream of a million payments.](.github/images/gas.webp)

A blade is as high as the gas of one payment, and what grows from one root shares one signature. A signature with ML-DSA-65, a
post-quantum algorithm, has 3,309 bytes, 51 times as many as that of an ordinary wallet, so a payment that is signed with it costs
more. But agents that share a key also share the signature, and with two agents, a payment already costs about as much as with an
ordinary wallet. This was measured on a local chain, see [all gas costs](contracts/README.md#gas-costs).

## A million payments with two transactions

![Strands of seaweed in a current, drawn with 1,048,576 pixels, each of them white or blue.](.github/images/stream.png)

When an agent buys many small things from the same seller, it signs only at the beginning. One transaction reserves the money, for
221,000 gas. After that, a payment is one hash, which the seller can check without the chain. One transaction at the end claims all
of them. For 1,048,576 payments, it costs 76,500 gas.

The picture has as many pixels as this stream has payments, one for each. A pixel is white if the hash of its payment is below the
brightness of the drawing at this point, and blue if not. The hashes come from this library, for a stream whose id and seed are zero.

## What was checked

| Part | State |
|---|---|
| The rules for budgets, reservations and stopping | Proven in [Lean](lean/README.md) |
| That the contracts follow these rules | Tested with long random runs, but not proven |
| Signatures, secrets, streams and the SDK | Tested on a local chain with real signatures |
| Payments on X Layer, with its precompiles and its stablecoins | Not tried yet |
| Audit by a third party | Not done yet |

The contracts may change before the first release. [What Is Guaranteed and What Is Not](contracts/README.md#what-is-guaranteed) has
the details.

### How do I use LEASH?

1. [Programming Guide for TypeScript](sdk/README.md)
1. [One-Time Payments for x402](sdk/README.md#one-time-payments-for-x402)
1. [Streams of Small Payments](sdk/README.md#streams-of-small-payments)
1. [Lost and Stolen Keys](sdk/README.md#lost-and-stolen-keys)
1. [Gas Costs](contracts/README.md#gas-costs)

### How does LEASH work?

1. [Design Overview](contracts/README.md)
1. [What Is Guaranteed and What Is Not](contracts/README.md#what-is-guaranteed)
1. [What Was Tested and What Was Not](contracts/README.md#what-was-tested-and-what-was-not)
1. [Rules and Proofs in Lean](lean/README.md)

### How do I hack on LEASH?

1. [Building and Testing](CONTRIBUTING.md)
1. [Comparing the Contract with the Rules](CONTRIBUTING.md#comparing-the-contract-with-the-rules)

## About the pictures

A program draws them in the style of the cyanotypes of algae that Anna Atkins published from 1843 on, in what is often called the
first book with photographs. A hapteron is the part of a seaweed that holds it to the rock.

## License

Licensed under the [MIT license](LICENSE).
