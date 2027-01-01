# A million payments with two transactions

[Read on the LEASH website](https://leash.hapteron.org/blog/a-million-payments/)

When an agent buys thousands of small things from one seller, each payment can be a single hash. Only the beginning and the end need a transaction.

Part 6 of 7, 5 minutes, 31 December 2026

An agent buys 60,000 short answers from a service, for 0.0001 dollars each. Together they cost 6 dollars. If the vault paid for each answer on its own, there would be 60,000 payments, and the cheapest one in [part 3](https://leash.hapteron.org/blog/cost-of-a-post-quantum-signature/) costs 20,735 gas.

LEASH has another way, called a stream. The agent reserves the money once. Then it sends one hash for each answer, directly to the seller and not to the chain. At the end, the seller collects everything with one transaction.

## A hash goes one way

A hash function takes any data and returns a number of a fixed length, here 32 bytes. This number is called the hash of the data. The same data always gives the same hash. But if you only have a hash, the only known way to find data that gives it is guessing, and there are far too many possibilities.

Now take a random number as a secret, and hash it. Hash the result again, and so on. This is a hash chain, and every number in it is called a link. We count from the end: the last hash is the start value, the one before it is link 1, and the secret is the link with the highest number. Whoever has link 5 can compute links 4, 3, 2 and 1 and the start value. Nobody can compute link 6 from link 5.

## One more link is one more payment

The agent makes a chain and gives its start value to the vault, together with the seller, the price of a unit and the time when the reservation expires. The money for all units is reserved at once, and it counts against the budgets of the agent and of everyone above it. Then:

1. The agent sends link 1. The seller hashes it once and gets the start value, so one unit is paid.
2. The agent sends link 2. The seller hashes it once and gets link 1, so two units are paid.
3. The agent sends link 5. The seller hashes it three times and gets link 2, so five units are paid.

The seller needs only the newest link, because it is worth everything before it. It cannot take more than it was given, because it cannot compute the next link. The agent cannot take a link back.

Which link does the agent send?

The agent has a chain of 6 links. It sends link 3 to the seller. The seller hashes it three times and gets the start value, so 3 units are paid. It cannot compute link 4, so it cannot take more.

If the agent sends a value that it made up, the seller hashes it again and again, but never gets the start value. Nothing is paid.

Each step down is one hash. The seller has no earlier link here, so it goes down to the start value. These are real SHA-256 hashes, computed in your browser from a random secret, and you see the first 4 of their 64 digits. LEASH uses another hash function, Keccak-256, and hashes the numbers of the reservation and of the chain into every link.

## Many chains, one number

To check a claim, the contract has to hash the link back to the start value. Every link of a chain costs about 100 gas, so a chain with a million links would be much too expensive. A stream has many short chains instead. In our measurement, there are 16,384 chains with 64 links each. That makes 1,048,576 units.

The vault does not store 16,384 start values. Two of them are hashed together into one number, two of these numbers are hashed together again, and after 14 steps, one number is left. This is called a Merkle tree, and the last number is its root. The vault stores only the root. When the seller collects the money, it sends the newest link and 14 hashes that lead from its chain to the root.

## What it costs

| A stream of 1,048,576 units | Gas |
| --- | --- |
| Reserve the money | 209,175 |
| Collect all of it, with one link | 73,490 |
| Both transactions, for each payment | 0.27 |

The first two numbers were [measured](https://github.com/hapteron/leash/blob/main/contracts/README.md#gas-costs) on a local chain, the third is computed from them. Streams were also tried on the testnet of X Layer. The low price needs many units. With 100 units, the same two transactions would come to about 2,800 gas for each. For one purchase, an ordinary payment is cheaper.

## Who can cheat, and by how much

The agent pays a few units ahead. Their number is called the window. With a window of 5, a seller that takes the money and stops has gained 5 units. At the price of our example, these are 0.0005 dollars.

- **Broken connections.** When a connection breaks, the agent counts units that were paid and did not arrive as lost. A dishonest seller could break it again and again. So the agent stops when too much is lost. By default, this is more than ten windows and one of a hundred units that arrived. For the 60,000 answers, less than 0.07 dollars can be lost.
- **A seller that waits too long.** The seller has to collect before the reservation expires, because after that, the money can go back to the vault. The library stops delivering four hours before. Collect hours before the end and not minutes, because somebody could fill the blocks of the chain until then.
- **Units that nobody uses.** Their money stays reserved until the stream expires, and it counts against the budget of the day on which it was reserved. The seller can give it back earlier.

The [programming guide](https://github.com/hapteron/leash/blob/main/sdk/README.md#streams-of-small-payments) describes all settings.

## What we had to correct

One mistake was in the handling of connections. When an agent connected again while its old connection still existed, both sides could wait for each other for ever. Now only the connection that was begun last goes on, and the seller closes the others. This was found with test applications and [corrected in December 2026](https://github.com/hapteron/leash/commit/63c0068).

The idea is not ours. Payments with hash chains were published in 1996 under the name [PayWord](https://people.csail.mit.edu/rivest/pubs/RS96a.pdf). LEASH connects them with a reservation that has to fit into every limit above the agent, as in [part 2](https://leash.hapteron.org/blog/agents-share-a-budget/).

The contract now has limits, guaranteed parts, secrets, one-time payments and streams. The last part is about how we looked for mistakes in it.

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it.
