<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset=".github/images/header-still.webp">
  <img src=".github/images/header.webp" alt="LEASH. The word is made of black blocks on a floor of white ones. Coloured blocks, the payments, run through the gaps between the letters.">
</picture>

LEASH sets budgets for AI agents that pay on their own. An owner puts stablecoins into a vault and gives every agent a limit for
each day, and an agent can give a part of its budget to other agents below it. A contract for X Layer, a layer 2 of Ethereum that can
check post-quantum signatures, enforces the limits: neither an agent, nor the program it runs in, nor whoever sends its transactions
can spend more.

LEASH has not been released yet. It is on the testnet of X Layer, but not on the mainnet, and no third party has audited it. See
[what was checked and what was not](#what-was-checked).

## Every payment stays within every limit above it

![An owner with a limit of 100 dollars a day has three agents: Research with 30, Purchasing with 40 and Support with 20. Each of them has agents below it. All are drawn as rows of squares, one for each dollar, and those below stand under the one above. The 4 dollars of Crawler fit into its own row, that of Research and that of the owner. The 15 dollars of Buyer 2 fit into its own row, but not into the 12 free squares of Purchasing. The free squares of Support and of Tickets below it are empty frames, because Support was stopped.](.github/images/budgets.webp)

Crawler pays 4 dollars, which fit into its own limit, into that of Research and into that of the owner. Buyer 2 asks for 15. It has 16
left itself, but Purchasing has only 12, so the contract refuses it. Support was stopped with a secret. This needs no signature, nobody
can undo it, and nothing below Support can pay any more.

The limits of several agents may add up to more than the limit above them, because not all of them spend everything on the same day.
An agent can also be guaranteed a part of the budget above it, which the others cannot use up.

## How a payment is made

![1. The agent signs with a post-quantum key or an ordinary wallet. 2. Anybody sends the request and pays the gas, but cannot change anything. 3. The contracts check the signature, the payee and every limit above. 4. The shop is paid in stablecoins, directly or as an x402 payment.](.github/images/way.webp)

Keys come from [Hapteron](https://github.com/hapteron/hapteron) and can be kept in another process. Agents can pay shops that accept
[x402](https://www.x402.org), if the token and the service that collects for the shop accept signatures of contracts (ERC-1271). If
the signatures of ordinary wallets can be forged one day, the loss per day is limited to the budgets of the agents that use them.

## What a payment costs

![Six columns of squares, one square for 1,000 gas of a payment: 83,000 for an ordinary wallet, 159,000 for one agent with ML-DSA-65, 85,000 if 2 agents share one signature, 31,000 for 10 agents, 21,000 for 50 agents, and 0.27 in a stream of a million payments.](.github/images/gas.webp)

A signature with ML-DSA-65, a post-quantum algorithm, has 3,309 bytes, 51 times as many as that of an ordinary wallet, so a payment
that is signed with it costs more. But agents that share a key also share the signature, and with two agents, a payment already costs
about as much as with an ordinary wallet. This was measured on a local chain, see [all gas costs](contracts/README.md#gas-costs).

## A million payments with two transactions

![L shapes, one inside the other, like dunes at night. They are drawn with 1,048,576 pixels, each of them white or black.](.github/images/stream.png)

When an agent buys many small things from the same seller, it signs only at the beginning. One transaction reserves the money, for
209,000 gas. After that, a payment is one hash, which the seller can check without the chain. One transaction at the end claims all
of them. For 1,048,576 payments, it costs 73,000 gas.

The picture has as many pixels as this stream has payments, one for each. A pixel is white if the hash of its payment is below the
brightness of the drawing at this point, and black if not. The hashes come from this library, for a stream whose id and seed are zero.

## Try it

An owner adds an agent with a limit of 10 dollars a day, 2 of them guaranteed. Then the agent pays:

```typescript
const limits = { cap: 10_000_000n, floor: 2_000_000n, expiry: now + 30 * day }
const draft = vault.draft(0).addNode(0, limits, agent.authority, stopHashOf(vault, 0, agentSecret), node)
await vault.send(owner, draft)

await vault.send(agent, vault.draft(node).pay(shop, 250_000n)) // 0.25 dollars
await vault.send(agent, vault.draft(node).pay(shop, 10_000_000n)) // refused: OverCap 1
```

These commands build everything and start a local chain, on which all examples of the [guide](sdk/README.md) run with real signatures.
They need Rust, Foundry and Node 24, see [Building and Testing](CONTRIBUTING.md).

```sh
git clone https://github.com/hapteron/hapteron
git clone https://github.com/hapteron/leash
sh hapteron/bindings/build.sh
(cd hapteron/bindings/typescript && npm install && npm run build)
(cd leash && npm install && npm run build && npm test)
```

## What was checked

![Four fields, each with fewer black squares than the one before. Full: the rules for budgets, reservations and stops are proven. Half full: the contracts are tested against these rules, and so are signatures, streams and the SDK. A few squares: payments, streams, stops and withdrawals were tried on the testnet. Empty: an audit by a third party and a run on the mainnet were not done yet.](.github/images/checked.webp)

The rules for budgets, reservations and stops are proven in [Lean](lean/README.md). That the contracts follow these rules is tested with
long random runs, but not proven. Signatures, secrets, streams and the SDK are tested on a local chain, with real signatures. On the
[testnet of X Layer](contracts/README.md#on-the-testnet), payments, streams, stops and withdrawals were tried with its precompiles and
with test coins. LEASH has not run on the mainnet yet, and no third party has audited it. The contracts may change before the first
release. See also [what is guaranteed and what is not](contracts/README.md#what-is-guaranteed).

## Read on

| How do I use LEASH? | How does LEASH work? | How do I hack on LEASH? |
|---|---|---|
| [Programming guide for TypeScript](sdk/README.md) | [Design overview](contracts/README.md) | [Building and testing](CONTRIBUTING.md) |
| [One-time payments for x402](sdk/README.md#one-time-payments-for-x402) | [What is guaranteed and what is not](contracts/README.md#what-is-guaranteed) | [Comparing the contract with the rules](CONTRIBUTING.md#comparing-the-contract-with-the-rules) |
| [Streams of small payments](sdk/README.md#streams-of-small-payments) | [What was tested and what was not](contracts/README.md#what-was-tested-and-what-was-not) | [Measuring the gas costs](contracts/README.md#gas-costs) |
| [Lost and stolen keys](sdk/README.md#lost-and-stolen-keys) | [Rules and proofs in Lean](lean/README.md) | |

## About the pictures

The first letter of the title is the logo of LEASH: a limit, a smaller limit inside it, and a payment. In the budgets above, a colour
stands for an agent and everything below it, and the shape of a square says what happened to a dollar.

## License

Licensed under the [MIT license](LICENSE).
