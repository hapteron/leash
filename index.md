# Budgets for AI agents that pay on their own

[Read on the LEASH website](https://leash.hapteron.org/)

LEASH gives AI agents daily spending limits. An owner deposits stablecoins into a vault on the X Layer testnet. The vault checks every payment against the agent’s limit and its team’s budget.

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it. [See what was checked](https://leash.hapteron.org/#checked)

## Every payment stays within every limit above it

Choose an agent and drag its payment. The payment counts for the agent and for everyone above it, so the limit with the least left decides.

Buyer 2 asks to pay $15, and the contract refuses it.

Buyer 2 may spend $20 a day and has $16 left. Purchasing, one level above it, may spend $40 and has only $12 left. The owner allows $100 for all together and has $55 left. A payment of $12 would fit into all three limits.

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

Before the first payment, a vault costs 3,454,451 gas, a new post-quantum key 512,868 and a new agent 242,514, once each.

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

### Connect to the testnet

```
import { createPublicClient, createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { xLayerTestnet as chain } from 'viem/chains'

const transport = http('https://testrpc.xlayer.tech/terigon')
const reader = createPublicClient({ chain, transport, pollingInterval: 1_000 })
const relayer = createWalletClient({ chain, transport, account: privateKeyToAccount(privateKey) })
// The relayer pays for the gas and has no other rights
```

### Build it

```
# Needs Foundry, Node 24 and Rust 1.90 with the target wasm32-wasip1
git clone https://github.com/hapteron/hapteron
git clone https://github.com/hapteron/leash
sh hapteron/bindings/build.sh
(cd hapteron/bindings/typescript && npm install && npm run build)
(cd leash && npm install && npm run build && npm test)
```

### The testnet of X Layer

The [faucet](https://web3.okx.com/xlayer/faucet) gives OKB for gas, and test coins.

**Chain** — `1952`

**Address of a node** — `https://testrpc.xlayer.tech/terigon`

**Factory that makes vaults** — `0xdb1de0a8e9cd2749ea723f0accffcd600b91b3f0`

**Test USDT, 6 decimals** — `0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c`

## What was checked, and what was not

See the [testnet results and gas measurements](https://leash.hapteron.org/reference/) for token compatibility, costs and links to the original tests.

**Proven** — The rules for budgets, reservations and stops, in Lean.

**Tested** — That the contracts follow these rules, with long random runs. Signatures, secrets, streams and the library, with real signatures on a local chain.

**Tried on the testnet** — Payments, streams, stops and withdrawals, with test coins. 10,000 payments of 40 agents were on the chain within 4 seconds. 20 agents asked for 60 from a budget of 30 at the same moment, and exactly 30 were paid.

**Not done yet** — An audit by a third party. LEASH has not run on the mainnet, no service that collects x402 payments was tried, and the contracts may change before the first release.

## What can still go wrong

The contract limits how much can be lost. It does not prevent every loss.

| What happens | What can be lost | What to do |
| --- | --- | --- |
| The key of an agent is stolen | Up to its limit on each day, until it is stopped | Stop the agent, with the key of the owner or with the stop secret of the agent |
| The key of the owner is stolen | All money that is not reserved for a payee | Use the emergency secret at once. It sends the money to an address that was fixed at the beginning. Whoever is first gets the money |
| The key of the owner is lost | Nothing at first, and agents go on. But nobody can change limits or withdraw | Use the emergency secret |
| An agent buys something useless | What it paid, within its limits | Give it a list of payees, or a lower limit |
| An agent pays just before and just after midnight UTC | Two daily limits within seconds | Choose the limit with this in mind |
| The issuer of the stablecoin freezes the vault | All money in the vault | Nothing in LEASH helps |
| X Layer switches off its check of post-quantum signatures | Nothing, but agents with such keys cannot pay, and the owner cannot withdraw | The stop secrets and the emergency secret still work |

[See everything that is not guaranteed](https://github.com/hapteron/leash/blob/main/contracts/README.md#what-is-not-guaranteed)

## Read it from the beginning

7 parts that build on each other. The first ones are for everybody, the last ones for people who write contracts.

1. [**An agent that can pay needs a limit outside its own program**](https://leash.hapteron.org/blog/limit-outside-the-program/)
2. [**How several agents share one budget**](https://leash.hapteron.org/blog/agents-share-a-budget/)
3. [**What a post-quantum signature costs, and how agents share one**](https://leash.hapteron.org/blog/cost-of-a-post-quantum-signature/)
4. [**What to do when the key of an agent is stolen**](https://leash.hapteron.org/blog/stolen-agent-key/)
5. [**How an agent pays a shop that accepts x402**](https://leash.hapteron.org/blog/paying-with-x402/)
6. [**A million payments with two transactions**](https://leash.hapteron.org/blog/a-million-payments/)
7. [**Rules in Lean, 150 planted mistakes and twelve applications**](https://leash.hapteron.org/blog/rules-tests-and-applications/)

## Questions

### Can I use it with real money?

Not yet. LEASH is on the testnet of X Layer, with test coins. It has not run on the mainnet, no third party has audited it, and the contracts may change before the first release.

### Who holds the money?

A vault of your own, which is a contract. It has no administrator and cannot be upgraded, so nobody can change its code. Money leaves it only through payments within the limits, a withdrawal by the owner, or the emergency secret. The issuer of the stablecoin can still freeze it.

### How is this different from a wallet that checks rules before it signs?

There, the rules hold as long as the place where the key signs is honest and works. In LEASH, the contract that holds the money checks them. It refuses a payment beyond a limit, whoever has the key of the agent.

### Does an agent need money for gas?

No. It signs a request, and anybody can send this request and pay for the gas, for example a service. Whoever sends it cannot change it.

### Can an agent pay anybody?

Yes, unless it has a list of payees. Then it and all agents below it can pay only the payees on this list.

### Can people approve payments?

Yes. A budget can belong to a group of keys, for example to two of three people. A program prepares the payment, and they sign it on their own computers.

### Which coins does it work with?

With ordinary ERC-20 tokens without fees. It was tried with the test USDT, USDC and USDG of X Layer. For shops with x402, the token also has to accept signatures of contracts. The test USDG does not.

### Why post-quantum keys, and can I use an ordinary wallet?

A large quantum computer could forge the signatures of ordinary wallets. An agent can use an ordinary wallet, unless you make a vault that refuses them. The key of the owner is always a post-quantum key. LEASH has used such keys on the testnet of X Layer.
