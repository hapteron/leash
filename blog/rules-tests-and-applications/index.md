# Rules in Lean, 150 planted mistakes and twelve applications

[Read on the LEASH website](https://leash.hapteron.org/blog/rules-tests-and-applications/)

Three ways in which we looked for mistakes in LEASH, what each of them found, and what each of them could not find.

Part 7 of 7, 5 minutes, 31 December 2026

An agent has a limit of 20 dollars a day and has spent 18. It asks for 5 more. The contract has to refuse, and a test can check this. But a vault can have many agents on several levels, with guaranteed parts, reservations, stopped agents and a midnight in between. Nobody can write a test for every combination.

We looked for mistakes with proofs, with random requests and with applications. Each of these ways misses something.

## Rules that a computer can check

[Lean](https://lean-lang.org) is a programming language in which you can also write proofs. The computer checks every step of a proof. The rules of LEASH for budgets, reservations and stopping are [one function in Lean](https://github.com/hapteron/leash/blob/main/lean/Leash/Spec.lean). It takes the state of a vault, the time and one request. Then it either refuses the request or returns the new state.

A theorem is a statement that is proven. Ours are about every state that a vault can reach, by any requests, in any order and with any keys. Three examples:

- `cap_holds`: on one budget day, an agent and everything below it never spend or reserve more than its limit. If the limit was changed on this day, the highest one counts.
- `order_does_not_matter`: if several payments at the same moment fit in one order, they fit in every order.
- `two_caps_happen`: an agent can spend its limit twice within a short time, once before the new day begins and once after. This theorem shows something that owners [should know](https://leash.hapteron.org/blog/agents-share-a-budget/).

## The contract is another program

The proofs are about the rules. The contract is written in another language, Solidity, and nothing is proven about its code. There is a [list of 11 differences](https://github.com/hapteron/leash/blob/main/lean/README.md#what-is-different-in-the-contract) between the two. For example, amounts have no upper limit in the rules, and in the contract they do.

So we compare them. A program makes random requests, and the rules answer each of them. Then the contract gets the same requests. It has to accept or refuse in the same way, and afterwards every agent, every reservation, the money and what every agent can still spend have to be the same. The file in the repository has 60 vaults with 100 requests each. The requests are not completely random: amounts are often exactly at a limit or one above it, and times are often at the end of a day.

## Would the comparison notice a mistake?

If a test never fails, the program may be right, or the test may be weak. To find out, you can plant mistakes. Take a copy of the rules, change one thing, and see whether any of the 6,000 answers changes. In the repository, this was done with 150 mistakes, one at a time. The requests noticed all of them. The file was [chosen because of this](https://github.com/hapteron/leash/blob/main/CONTRIBUTING.md#comparing-the-contract-with-the-rules): other random requests may miss some.

For this article, we planted 48 mistakes again and wrote down which request noticed each of them. All 48 were noticed. After 100 requests, it was only half of them. The last one needed 1,940 requests: a seller that collects more than was reserved.

After how many requests do you stop?

Of 48 planted mistakes, 1 was noticed after 1 request, 6 after 10 requests, 24 after 100, 44 after 1,000 and all 48 after 6,000. The last one was noticed by request 1,940.

### All 48 mistakes, and the request that noticed each of them

| Request | Mistake |
| --- | --- |
| 1 | A deposit counts only from the next day. |
| 2 | An ordinary key is accepted where only post-quantum keys are allowed. |
| 4 | The tree can get one level too deep. |
| 7 | The list of payees is ignored. |
| 8 | An agent cannot spend the last unit of its limit. |
| 8 | A payment does not lower the free money. |
| 13 | The counters do not start again on a new day. |
| 14 | The guaranteed part of a new agent is not charged above it. |
| 17 | The level above is charged as if nothing were guaranteed. |
| 17 | The level above pays for what was already guaranteed. |
| 17 | The money of the day forgets what was spent on this day. |
| 22 | A reservation can be given back twice. |
| 22 | Money that comes back counts twice on the same day. |
| 23 | A payment of nothing is accepted. |
| 27 | A withdrawal does not lower the money of the day. |
| 28 | A new day starts without the guaranteed parts of the agents below. |
| 33 | Reserved money can be spent again. |
| 37 | Payments are not compared with the money of the day. |
| 54 | A reservation can be made that has already expired. |
| 58 | Only the limit of the agent itself is checked. |
| 76 | An agent can spend one unit more than its limit. |
| 84 | An agent can pay after its time has ended. |
| 84 | An agent below a stopped one can still pay. |
| 86 | Money that comes back is returned to the levels above in full, although a part of it was guaranteed. |
| 108 | Money that comes back is not given back to the levels above. |
| 109 | A changed guarantee is added, and the old one stays. |
| 109 | A stopped agent keeps its guaranteed part. |
| 115 | A guaranteed part can be larger than the limit. |
| 125 | A reservation of an earlier day lowers what was spent today. |
| 127 | A reservation can last too long. |
| 133 | A new limit does not charge the level above. |
| 134 | A guarantee can fall below those of the agents below. |
| 150 | Anybody can give a reservation back before it expires. |
| 157 | A one-time payment can be collected too late. |
| 172 | The limits of a stopped agent can still be changed. |
| 217 | An agent can change its own limit. |
| 229 | An agent can pay one second too long. |
| 251 | A stopped agent can still give orders. |
| 267 | A guarantee is changed with the counter of an earlier day. |
| 304 | More is guaranteed to agents than the one above them has. |
| 347 | A one-time payment can be collected in parts. |
| 364 | An agent can change agents that are not below it. |
| 723 | An agent can add agents below somebody else. |
| 828 | A reservation is free again one second too late. |
| 1,089 | Stopping an agent twice gives its guaranteed part back twice. |
| 1,209 | Only the list of payees of the agent itself is asked. |
| 1,921 | The guaranteed part of the owner can be lower than its limit. |
| 1,940 | A seller can collect more than was reserved. |

One cube is one planted mistake. It stands at the number of requests that was enough to notice it, and the bright ones are not noticed yet. Measured on 31 December 2026 with copies of the rules and the 6,000 requests in [runs.txt](https://github.com/hapteron/leash/blob/main/contracts/test/runs.txt). These are not the 150 mistakes of the repository.

## What applications found

If the rules and the contract have the same mistake, they give the same answers, and the comparison notices nothing. This has happened. An agent could make a reservation that had already expired. Nobody could collect such a one-time payment, and anybody could release such a stream before the seller had its money. The rules allowed it, and so did the contract.

It was corrected after we had written twelve applications against LEASH, among them shops, a payroll, a relay service, a company over 90 days, and thieves. They ran on a local chain whose nodes are late, lose answers and forget transactions. No payment was made twice, lost, or made beyond a budget. But the applications found other problems, mostly in the library that programs use:

- After a crash of a shop, a cheap payment could count for something expensive.
- Both sides of a [stream](https://leash.hapteron.org/blog/a-million-payments/) could wait for each other for ever.
- If a node had dropped a transaction, the program noticed it only after three minutes. Now it takes some seconds.

All of this is [corrected](https://github.com/hapteron/leash/commit/63c0068). The rules in Lean know nothing of crashes and connections, so no proof about them could have found it.

## Proofs also made payments cheaper

An earlier version of the contract walked from the agent to the owner three times for every payment. One walk is cheaper, but harder to understand. So the new way was written down in Lean, and it is proven that it gives the same result as the rules. In [this change](https://github.com/hapteron/leash/commit/90871af), a payment signed by an ordinary wallet went from 96,113 to 82,847 gas, and one of 50 agents with the same key from 30,088 to 20,738.

## What is open

- The rules are proven, and the contract is only tested.
- For signatures, the collection of one-time payments and the library, there are tests and no proofs.
- Everything depends on the token and the chain. The [list of what is not guaranteed](https://github.com/hapteron/leash/blob/main/contracts/README.md#what-is-not-guaranteed) is longer than the list of what is.
- No service that collects [x402 payments](https://leash.hapteron.org/blog/paying-with-x402/) for shops has been tried.

You can repeat the comparison. The three numbers are the seed of the random requests, the number of vaults and the requests for each vault. Another seed gives other requests.

```
cd lean
lake exe runs 278 60 100 > ../contracts/test/runs.txt
cd ../contracts && forge test --match-contract Conformance -vv
```

If the contract and the rules ever give different answers, or if you find a rule that is wrong, please [open an issue](https://github.com/hapteron/leash/issues).

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it.

[Read the code](https://github.com/hapteron/leash)
