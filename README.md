# LEASH

Budgets for AI agents that pay on their own, with post-quantum keys. An owner puts stablecoins into a vault and gives every
agent a limit for each day. An agent can give a part of its budget to other agents below it, and all of them together stay
within every limit above them. One secret stops an agent and everything below it. A contract for X Layer, a layer 2 of Ethereum
that can check post-quantum signatures, enforces this: neither an agent, nor the program it runs in, nor whoever sends its
transactions can spend more than these limits.

Low overhead is the key focus. A signature with ML-DSA-65, a post-quantum algorithm, has 3,309 bytes, 51 times as many as the
signature of an ordinary wallet, so a payment that is signed with it costs 161,000 gas instead of 96,000. With LEASH, agents that
share a key also share a signature, and then fifty payments cost 30,000 gas each. When an agent buys many small things from the
same seller, it signs only at the beginning. Reserving the money costs 221,000 gas, after that a payment is one hash, and one
transaction at the end claims up to a million of them for 76,500 gas.

Agents can pay shops that accept [x402](https://www.x402.org), if the token and the service that collects for the shop accept
signatures of contracts (ERC-1271). Keys come from [Hapteron](https://github.com/hapteron/hapteron) and can be kept in another
process. An agent can also use an ordinary wallet. If the signatures of such wallets can be forged one day, the loss per day is
limited to the budgets of these agents.

The rules for budgets are written in [Lean](lean/README.md), together with proofs about them. The contract has to give the same
answers as these rules.

LEASH has not been released yet, and it is not deployed on any public chain. No third party has audited it, and the contracts may
change before the first release. Only the rules are proven. That the contracts follow them is tested, but not proven.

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

## License

Licensed under the [MIT license](LICENSE).
