# How several agents share one budget

[Read on the LEASH website](https://leash.hapteron.org/blog/agents-share-a-budget/)

Every agent has a limit, and some have a part that is guaranteed to them. The limits may add up to more than the budget. The guaranteed parts may not.

Part 2 of 7, 5 minutes, 31 December 2026

An owner allows 40 dollars a day for three agents. Search buys search results. Orders buys spare parts. Backup has one bill each evening: 10 dollars for storage.

The owner could divide the money into three equal parts of about 13 dollars. But on some days Search needs 20 dollars and Orders needs 3. Then Search has to stop at 13, although a large part of the 40 dollars is not used.

## Limits may add up to more than the budget

So the owner gives each of the three agents a limit of 20 dollars. Together this is 60, which is more than the 40 that they can spend. This is allowed. For every payment, the contract from [part 1](https://leash.hapteron.org/blog/limit-outside-the-program/) now looks at two numbers: what the agent has left, and what the owner’s budget has left. The payment has to fit into both.

On most days this works well, because the three agents do not all need 20 dollars on the same day. On a busy day it does not. Search spends 20 dollars, Orders spends 20 dollars, and in the evening nothing is left for the bill of Backup.

## A part that is guaranteed

For this case, an agent can have a second number. The documents of LEASH call the two numbers cap and floor:

- The **cap** is the limit: the most that the agent can spend in a day.
- The **floor** is the part of the budget that is guaranteed to the agent. The others cannot use it, whether the agent has spent it yet or not.

If Backup has a floor of 10 dollars, then Search and Orders together can spend only 30. Look at the day without a guaranteed part first, and then choose 10.

How much is guaranteed for Backup?

The budget for all three agents is 40 dollars. Search and Orders each ask for 5 dollars, in turns, until they have spent 20 dollars or are refused. In the evening, Backup asks for 10 dollars.

- 0 dollars: Search spends 20, Orders spends 20, and Backup is refused.
- 5 dollars: Search spends 20 and Orders 15. Only 5 are left, and Backup is refused.
- 10 dollars: Search spends 15, Orders spends 15, and Backup pays its bill.
- 15 dollars: Search spends 15 and Orders 10. Backup pays its bill, and 5 are left over.
- 20 dollars: Search spends 10 and Orders 10. Backup pays its bill, and 10 are left over.

One block is 5 dollars. Search and Orders ask for 5 dollars in turns, until they have spent 20 or are refused. In the evening, Backup asks for 10. The amounts are an example, and your browser computes the result with the rule of the contract.

A guaranteed part has a price. Choose 20. Now Search and Orders have to stop at 10 dollars each, and 10 dollars are left over in the evening, because Backup needs only half of what is guaranteed to it.

Caps may add up to more than the budget. Floors may not: the contract [refuses a new floor](https://github.com/hapteron/leash/blob/main/contracts/README.md#budgets) if all floors together would be more than what is guaranteed one level above. There is also a condition that the contract cannot enforce. At the beginning of the day, the vault must have enough free money for all floors, and the owner must not take it out. Nobody can guarantee 10 dollars from an empty vault.

## Agents below agents

An agent can also give a part of its budget to other agents below it. It can do this by itself, without the owner. The result is a tree: the owner at the top, agents below, and more agents below them. When the owner makes the vault, a setting says how many levels there can be.

The rule stays the same, but it now holds on every level. A payment counts for the agent that pays and for everybody above it, up to the owner. If it is too much on one level, the contract refuses it.

The [start page](https://leash.hapteron.org/#budgets) has an example with three levels. Buyer 2 has 6 dollars left and asks for 6. Purchasing, one level above, has only 5 left, so the payment is refused. The error names the level that refused, for example `OverCap 3` for number 3 in the tree. The program of Buyer 2 can then see that a smaller payment may still work, and that its own limit was not the problem.

## Two agents at the same moment

Suppose that 5 dollars are left, and Search and Orders both ask for 5 dollars in the same second. If each program kept its own count, both could see 5 dollars and both could pay.

A contract carries out requests one after the other. The second request already sees what the first one did, and is refused. We tried this on the testnet, a chain for tests where the coins have no value: 20 agents asked for 60 dollars in total at the same moment, and the budget was 30. [Exactly 30 were paid.](https://github.com/hapteron/leash/blob/main/contracts/README.md#on-the-testnet)

The program that was refused has to deal with this. It cannot rely on what it read a second ago.

## What “a day” means

All limits start again at midnight UTC, at the same moment for the whole tree. The owner can choose another length than a day when the vault is made. This has two results that may surprise:

- A budget of 40 dollars a day does not mean 40 dollars in any 24 hours. Agents can spend 40 just before midnight and 40 just after it. Within a few seconds, this is 80.
- A lower limit does not bring money back. If Search has spent 18 dollars and the owner then lowers its cap to 10, Search cannot pay any more today, but the 18 dollars are spent.

Until now, the contract simply knew which agent was asking. On a chain, everybody can send a request and say that it comes from Search. The next part shows how the contract finds out, and what this costs.

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it.
