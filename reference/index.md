# LEASH testnet results, spending limits and gas costs

[Read on the LEASH website](https://leash.hapteron.org/reference/)

X Layer testnet · Chain ID 1952 · December 2026

LEASH is a set of smart contracts and a TypeScript SDK for giving AI agents spending limits. The vault that holds the tokens checks every payment against the agent’s budget and the budgets above it.

LEASH has run on the X Layer testnet with test tokens. It has no mainnet deployment or independent audit. The examples below use test funds or simulated amounts.

## Why can a vault refuse $15 when the agent has $16 left?

In the [payment demo](https://leash.hapteron.org/#budgets), Buyer 2 has spent $4 of its $20 daily limit. Its team, Purchasing, has spent $28 of $40. A $15 payment would take the team to $43, so the vault refuses it. A $12 payment fits both limits.

The contract counts spending over a configured period, such as a day. The agent and its parents also have to be active, the payee must be allowed, and the vault needs enough free funds. The [budget rules](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/contracts/README.md#budgets) explain how a guaranteed share affects the amount available.

## Which tokens worked for one-time x402 payments?

On the X Layer testnet, a shop could collect a reserved payment in test USDT and test USDC. Test USDG did not accept the vault’s contract signature. These results apply to the specific test contracts used in December 2026.

The token needs to support EIP-3009 transfers and ERC-1271 contract signatures. A payment service collecting for a shop must also accept contract signatures. The team has not tested a third-party x402 collection service. See the [testnet report](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/contracts/README.md#on-the-testnet) and the [x402 SDK example](https://github.com/hapteron/leash/blob/main/sdk/README.md#one-time-payments-for-x402).

## How much gas did a payment use?

One ML-DSA-65 payment used 159,030 gas on the local development chain and 159,750 gas on the X Layer testnet. Gas measures work. The fee in tokens also depends on the gas price.

| Operation | Environment | Gas |
| --- | --- | --- |
| One ML-DSA-65 payment, one level below the owner | Local | 159,030 |
| One ML-DSA-65 payment | X Layer testnet | 159,750 |
| 50 payments sharing one key and one signature | Local | 1,036,792 total |
| Collect a one-time payment in test USDT | X Layer testnet | 90,971 |
| Collect a one-time payment in test USDC | X Layer testnet | 94,958 |

The local benchmark uses whole transactions with real signatures. To reproduce it, follow the [build instructions](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/CONTRIBUTING.md) and run `npm run gas`. Compare the [local measurements](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/contracts/README.md#gas-costs) with the [testnet measurements](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/contracts/README.md#on-the-testnet).

## What does one million payments mean?

In the local benchmark, a buyer reserved funds for 1,048,576 units of service from a single seller. The buyer paid for each unit off chain. The seller could then claim the total in one transaction.

Reserving the stream used 209,175 gas and claiming it used 73,490. That comes to about 0.27 gas per unit for a fully used stream. There were two on-chain transactions. This measures the cost per unit. The experiment did not measure throughput.

Read the [benchmark table](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/contracts/README.md#gas-costs) and the [stream example](https://github.com/hapteron/leash/blob/main/sdk/README.md#streams-of-small-payments).

## What did the proofs and tests cover?

The Lean proofs cover a model of budgets, reservations and stops. The team tested the Solidity implementation against the model. An agent can still pay for the wrong thing within its budget, and a token issuer can still freeze funds.

See [how the model differs from the contract](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/lean/README.md#what-is-different-in-the-contract) and [what the contract cannot guarantee](https://github.com/hapteron/leash/blob/cf2e053e69699a062cc5ab553b7e8da9bc7f4c78/contracts/README.md#what-is-not-guaranteed).
