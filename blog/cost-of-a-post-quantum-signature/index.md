# What a post-quantum signature costs, and how agents share one

[Read on the LEASH website](https://leash.hapteron.org/blog/cost-of-a-post-quantum-signature/)

An ML-DSA-65 signature is 3,309 bytes, about 51 times the size of a 65-byte wallet signature. Agents with the same key can divide the cost between them.

Part 3 of 7, 4 minutes, 31 December 2026

An agent wants to pay 25 cents. Its program writes a request with the number of the agent, the shop, the amount and a deadline. In our test, the data of the whole transaction has 3,780 bytes. 3,309 of them are the signature of the agent.

The signature is needed because everybody can send a request to a contract. It is also most of what the payment costs.

## What a signature shows

Every agent has two numbers that belong together. The **private key** stays with the program of the agent. The **public key** can be known by everybody, and the contract knows it too. With the private key, the program computes a signature for exactly one request. With the public key, the contract checks that the signature fits.

If somebody changes the amount or the shop, the signature does not fit any more. So it does not matter who brings the request to the chain. Anybody can send it and pay the fee, and [can change nothing in it](https://github.com/hapteron/leash/blob/main/contracts/README.md#who-can-act). The agent itself needs no money for fees.

## Why the usual signature may not be enough

An ordinary wallet makes signatures of 65 bytes. They are safe today. But a large quantum computer could compute the private key from the public key, and then sign everything. As far as is publicly known, nobody has such a computer yet, and we do not know when somebody will.

There are newer signatures that are made to withstand it. They are called post-quantum signatures. LEASH uses two of them, both standards of the American institute NIST: [ML-DSA](https://csrc.nist.gov/pubs/fips/204/final) and [SLH-DSA](https://csrc.nist.gov/pubs/fips/205/final). A chain needs a built-in function to check them at a reasonable price. The testnet of X Layer has these functions, and there the contracts of LEASH were tried with them.

The owner of a vault always needs a post-quantum key. Agents can also use an ordinary wallet, unless the owner has forbidden this when the vault was made. If ordinary signatures can be forged one day, the loss for each budget day is limited to the [budgets](https://leash.hapteron.org/blog/agents-share-a-budget/) of the agents that use them.

## What one payment costs

A chain counts work and data in a unit called **gas**. Whoever sends a transaction pays for its gas. We measured whole payments on a local chain, a chain on one computer that is only for tests. Its built-in functions cost as much gas as those of X Layer in December 2026:

| Payment | Gas for each payment |
| --- | --- |
| signed by an ordinary wallet | 82,828 |
| signed with ML-DSA-65 | 159,030 |
| signed with SLH-DSA-128s | 341,000 |

On the testnet, a payment with ML-DSA-65 cost 159,750, which is close to it. The [complete table](https://github.com/hapteron/leash/blob/main/contracts/README.md#gas-costs) has the other operations too.

Why almost twice as much? We looked at the transactions on the local chain again for this text. An agent directly below the owner, or one level further down, pays exactly the least price that the rule [EIP-7623](https://eips.ethereum.org/EIPS/eip-7623) sets for the data of a transaction. Checking the signature and all limits is less work than this price covers. So the bytes decide, and most of the bytes are the signature. Only deeper in the tree does the work count: 4 levels below the owner it is 165,259 gas, and 8 levels below it is 188,147.

## One signature for several agents

If the signature is the expensive part, several payments should use the same one. In LEASH, several agents can belong to the same key. Each has its own limit. When they want to pay, one signature covers a list of all their payments. Each payment in the list is [carried out or refused on its own](https://github.com/hapteron/leash/blob/main/sdk/README.md#several-payments-with-one-signature).

How many agents share one signature?

Gas for each payment:

- 1 agent with an ML-DSA-65 key: 159,030
- 2 agents with the same key: 84,766
- 10 agents with the same key: 31,395
- 50 agents with the same key: 20,735
- For comparison, an ordinary wallet with one signature for each payment: 82,828

Each tower is one payment, and one layer is 10,000 gas. All numbers were measured on the local chain with real signatures. We measured 1, 2, 10 and 50 agents, and nothing between them.

With two agents, a payment costs about as much as with an ordinary wallet. With ten, it costs less than half of that. The wallet in this comparison signs each payment alone. A single agent that has ten payments to make can also put them into one request: this costs 258,157 gas, or about 25,800 for each.

## What sharing a key means

- **A thief gets more.** Whoever steals the shared key has the budgets of all agents that use it.
- **The agents have to run together.** One program has to hold the key and collect the payments. So sharing fits agents that run in the same place. Agents on different computers should have keys of their own.
- **There must be something to share.** If only one agent pays at this moment, its payment costs the full 159,030 gas.

## What these signatures do not protect

LEASH [only protects the vault](https://github.com/hapteron/leash/blob/main/contracts/README.md#what-is-not-guaranteed). The chain itself, the issuer of the stablecoin and the accounts of the shops also have to withstand a quantum computer. X Layer can also switch off the functions that check the new signatures. Then agents with these keys cannot pay, and the owner cannot withdraw. Only secrets that were prepared before still work.

And no signature helps against a much simpler problem that exists today: somebody copies the private key from the computer of the agent. The next part is about this case.

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it.
