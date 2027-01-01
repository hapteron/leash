# What to do when the key of an agent is stolen

[Read on the LEASH website](https://leash.hapteron.org/blog/stolen-agent-key/)

How much a thief can spend with the key of an agent, how to notice it, and how to stop the agent without any signature.

Part 4 of 7, 5 minutes, 31 December 2026

An agent has a limit of 10 dollars a day. On Monday, somebody copies its key from the computer on which it runs. From now on, two programs can sign payments for this agent. The signatures of both are right, so the contract cannot tell them apart.

## One limit is lost for each day

The contract still checks every payment. The thief can spend what the agent could spend, and not more: 10 dollars a day, or less if a [limit above the agent](https://leash.hapteron.org/blog/agents-share-a-budget/) is used up. If the agent has a list of payees, the money can only go to them.

Two details make it worse:

- The limit starts again at midnight UTC. A thief can spend 10 dollars shortly before midnight and 10 dollars shortly after it. So 20 dollars can be gone within seconds.
- Money can also be reserved for a payee who collects it later. A reservation counts against the limit at once, but it stays valid after the agent was stopped, until it expires. The longest time for this is fixed when the vault is made.

The key is stolen on Monday. When do you notice it, and what do you do then?

The agent has a limit of 10 dollars a day, and the thief spends everything each day.

- You stop the agent on Wednesday: 30 dollars are lost, and nothing after that day.
- You give the agent a new key on Wednesday instead: the thief has added another agent below it, which goes on. By Sunday, 70 dollars are lost.

One bundle is the limit of one day, 10 dollars. This is a computed example of the worst case, without reservations.

## A new key is not enough

An agent can give a part of its budget to other agents below it. With the stolen key, the thief can do this too, and give the new agent a key of their own. If you then replace the stolen key, the new agent stays where it is, and it can go on paying from the same budget.

So stop the agent. This also stops everything below it, and nobody can undo it. Then the owner, or an agent above it, adds a new agent with a new key and the same limits. If a part of the budget was guaranteed to the stopped agent, this part becomes free only on the next day.

## The numbers show that somebody else has the key

Every signed request has a number. The contract counts the requests of each key, and accepts each number once. If only one program should have the key, it can compare the count before and after its own payment. In the code, an agent is called a node:

```
const account = (await vault.node(node)).authority
const before = await vault.nonceOf(account)
await vault.send(agent, vault.draft(node).pay(shop, 100_000n))
console.log((await vault.nonceOf(account)) - before) // 1n: if it is more, somebody else has the key
```

This also works while all payments of the agent succeed. But it shows a theft only after the thief has used the key. A key that was copied and not used yet leaves no trace on the chain.

## The stop needs a secret and no signature

Every agent has a stop secret, a long random number. The chain stores only its hash. A hash is a number that is computed from the secret, and nobody can compute the secret from it. Whoever shows the secret stops the agent and everything below it:

```
await vault.stopWithSecret(node, agentSecret)
```

This works without any key, so also if the key of the owner is lost. It costs [34,047 gas](https://github.com/hapteron/leash/blob/main/contracts/README.md#gas-costs), measured on a local chain. Somebody who finds the secret can stop the agent, but cannot take money with it. Keep it on another computer than the key of the agent.

An agent chooses the stop secret of each agent that it adds, and everybody can read the hashes. In an earlier version, an agent could copy the hash of another secret, for example the one for emergencies. If somebody then used this secret to stop the added agent, everybody could read it. [This was corrected](https://github.com/hapteron/leash/commit/90871af): now each hash also contains what the secret is for.

## The key of the owner is worth more

With the key of the owner, a thief can withdraw all free money at once. Free means everything that is not reserved. Stopping the owner does not prevent this. Only the emergency secret helps: it sends all free money to an address that was fixed when the vault was made.

This is not certain. If the thief withdraws before you, the money is gone. After an emergency, everybody knows the secret, so do not pay into this vault any more.

## All cases

| What happened | What can be lost | What to do |
| --- | --- | --- |
| The key of an agent is stolen | Its limit for each day until the stop. Reservations stay until they expire | Stop the agent, then add a new one |
| A key that several agents share is stolen | The same, for all these agents | Stop all of them |
| The key of an agent is lost | No money. The agent can do nothing more, agents below it go on | An agent above it, or the owner, gives it a new key |
| The key of the owner is stolen | All free money, also after the owner was stopped | Use the emergency secret at once. Whoever is first gets the money |
| The key of the owner is lost | Agents go on, but the owner cannot change limits or withdraw any more | Use the emergency secret |
| A stop secret is lost | No money. Only the agent itself or somebody above it can stop it | An agent above it, or the owner, sets a new secret |
| Others have seen a stop secret | No money, but anybody can stop this agent | An agent above it, or the owner, sets a new secret |
| The emergency secret is lost | Nothing now. Nothing helps if the key of the owner is lost or stolen later | Move the money to a new vault |
| Others have seen the emergency secret | Anybody can send the free money to the emergency address, but nowhere else | Move the money to a new vault |

The details are in the [programming guide](https://github.com/hapteron/leash/blob/main/sdk/README.md#lost-and-stolen-keys) and in the list of [what is not guaranteed](https://github.com/hapteron/leash/blob/main/contracts/README.md#what-is-not-guaranteed).

Money that a thief has spent does not come back. So decide three things before a theft: how high the daily limit is, which payees are allowed, and how often a program looks at the numbers.

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it.
