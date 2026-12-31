# Budgets for AI agents that pay on their own

[Read on the LEASH website](https://leash.hapteron.org/)

LEASH gives AI agents daily spending limits. An owner deposits stablecoins into a vault on the X Layer testnet. The vault checks every payment against the agent’s limit and its team’s budget.

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it. [See what was checked](https://leash.hapteron.org/#checked)

## Every payment stays within every limit above it

At the start, Buyer 2 has $16 left and its team has $12 left. A $15 payment exceeds the team budget, so the contract refuses it. Each square represents one dollar.

The owner allows $100 a day.

$45 of it is spent, by agents on two levels below.

## How a payment is made

1. **The agent signs**

   With a post-quantum key or an ordinary wallet. The key can stay in another process.
2. **Anybody sends it**

   Whoever sends the request pays for the gas, but cannot change anything in it.
3. **The contract checks it**

   It looks at the signature, the payee and every limit above the agent.
4. **The shop is paid**

   In stablecoins, directly or through [x402 with a compatible token](https://leash.hapteron.org/reference/#x402).

## What a payment costs

Local gas cost per payment, rounded. Each square represents 1,000 gas. An ML-DSA-65 signature is 3,309 bytes, about 51 times the size of a 65-byte wallet signature. Agents that share a key also share the signature, so each payment costs less.

- **83,000** gas per payment — One payment, signed by an ordinary wallet
- **159,000** gas per payment — One agent with a post-quantum key
- **85,000** gas per payment — 2 agents share a signature
- **31,000** gas per payment — 10 agents share a signature
- **21,000** gas per payment — 50 agents share a signature
- **0.27** gas per payment — A stream of a million payments

Gas of whole transactions with real signatures, measured on a local chain in December 2026. [See all gas costs](https://github.com/hapteron/leash/blob/main/contracts/README.md#gas-costs)

## A million payments with two transactions

In a local test, one buyer reserved a stream for one seller. The first transaction used 209,175 gas. The seller checked each payment off chain and claimed the total in a second transaction for 73,490 gas.

The picture has 1,048,576 pixels, one for each off-chain unit of service.

## What it was tried with

All of this ran on a local chain that lost answers on purpose, and programs were stopped at random moments. In no run was a payment made twice or beyond a budget.

- **A graphics processor, paid by the second**

  An agent rents it for five days, at $0.0005 for each second.
- **Answers of a language model, paid by the word**

  The money goes in small steps while the answer arrives.
- **1,000 freelancers from one list**

  The list has mistakes, and the program is stopped again and again. Nobody is paid twice.
- **Reports from a shop with x402**

  The agent pays in the usual format of x402, with a signature of the vault.
- **A daily contest with prizes**

  Every player pays the entry from its own budget. The prizes come from another one.
- **Ninety days of a company**

  Departments, teams and agents spend from one tree of budgets.

## An agent with 10 dollars a day

The TypeScript SDK runs in Node and browsers. Follow the [SDK guide](https://github.com/hapteron/leash/blob/main/sdk/README.md) to build it from source and run the examples.

### Add an agent

```
// 10 dollars a day, 2 of them guaranteed
const limits = { cap: 10_000_000n, floor: 2_000_000n, expiry: now + 30 * day }

const draft = vault.draft(0)
draft.addNode(0, limits, agent.authority, stopHashOf(vault, 0, agentSecret), node)
await vault.send(owner, draft)
```

### Pay

```
await vault.send(agent, vault.draft(node).pay(shop, 250_000n))
// 0.25 dollars, paid

await vault.send(agent, vault.draft(node).pay(shop, 10_000_000n))
// refused: OverCap 1
```

### Stop the agent

```
// The owner, with a signature
await vault.send(owner, vault.draft(0).stopNode(node))

// Or anybody who has the stop secret, without a signature
await vault.stopWithSecret(node, agentSecret)
```

## What was checked, and what was not

See the [testnet results and gas measurements](https://leash.hapteron.org/reference/) for token compatibility, costs and links to the original tests.

**Proven** — The rules for budgets, reservations and stops, in Lean.

**Tested** — That the contracts follow these rules, with long random runs. Signatures, secrets, streams and the library, with real signatures on a local chain.

**Tried on the testnet** — Payments, streams, stops and withdrawals, with the precompiles of X Layer and test coins.

**Not done yet** — An audit by a third party. LEASH has not run on the mainnet, and the contracts may change before the first release.
