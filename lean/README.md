# Rules and Proofs

The rules of LEASH for budgets, reservations and stopping are functions in Lean, all in [`Spec.lean`](Leash/Spec.lean).
`Tree.step` takes what a vault has stored, the time and one request, and either refuses or returns the new state. The theorems are
about this same function. They hold for every state that can be reached by any requests, in any order and with any keys. No
library is needed.

```sh
lake build                                  # checks all proofs, and the axioms behind the main results
lake exe runs SEED VAULTS REQUESTS          # random requests, with the right answers
```

| File | What it is about | Main results |
|---|---|---|
| `Spec` | The rules | |
| `Sum`, `Path`, `Walk` | Sums, the path to the owner, and changing the nodes on it | |
| `Counters`, `Total` | The counters of all nodes fit together, and what a branch spends is within them | `charge_consistent`, `refund_consistent` |
| `Ledger` | A record of what every node spent, which only the proofs use | |
| `Edits`, `Safety`, `SafetySpend`, `SafetyStop`, `SafetyAddNode`, `SafetyLimits` | Every request keeps every invariant | |
| `Always` | So the invariants hold in every state that can be reached | `Reachable.inv` |
| `Changes` | What a request can change | `step_limits`, `reserve_term` |
| `Caps` | How much can be spent, by whom and over how long | `cap_holds`, `containment`, `loss_in_window` |
| `Risk` | How much can be paid and reserved with stolen keys or forged signatures. This can be much less than all their caps together | `loss_at_risk`, `quantum_containment` |
| `Floors` | What a node can spend now, exactly, and that its floor stays, whatever is spent by nodes that are not below it | `pay_iff`, `floor_pays`, `floor_cannot_be_taken` |
| `Stop` | Stopping always works, cannot be undone and changes nothing for others | `stop_secret_always_works`, `stop_is_final`, `stop_affects_no_others` |
| `Money` | The vault has what it owes, and in which ways money can leave it | `solvent`, `free_falls_only_by`, `reservation_is_safe`, `no_early_release` |
| `Works` | What is always possible, and when exactly a node can be added and limits can be changed | `owner_can_always_withdraw`, `addNode_iff`, `setLimits_iff` |
| `Order` | If payments made at the same moment all fit in one order, they fit in every order | `order_does_not_matter` |
| `Permissions` | Who can do what | `own_key_only`, `inactive_node_is_refused`, `only_allowed_payees`, `walks_are_short` |
| `OneWalk` | How the contract computes a payment: in one walk to the owner, from two numbers for each node in one word. The result is the same as that of the rules | `Tree.spendOnce_eq`, `leftWalk_eq`, `word_take`, `setLimits_same_floor` |
| `Secrets` | Why it does not help to copy the hash of a secret, also from another vault | `copied_hash_gives_no_power` |
| `Examples` | Small examples which show that the bounds are tight, and what may surprise | `two_caps_happen` |

[`Audit.lean`](Audit.lean) lists the main results. `lake build` fails if one of them rests on anything but the three standard
axioms of Lean. [`Runs.lean`](Runs.lean) is the program that makes random requests for
[`Conformance.t.sol`](../contracts/test/Conformance.t.sol), which gives them to the contract and compares every answer.

## What is different in the contract

The proofs are about the rules and not about the code of the contract. These are the differences:

| In the rules | In the contract |
|---|---|
| A request says which node makes it, and that is taken as true | The caller has to be the account of this node, or the request has to be signed by it |
| `stopWithSecret` is a request of somebody who has the right secret | The hash of the secret is compared |
| Amounts, times and the number of nodes have no limit | What does not fit is refused: caps have 80 bits, the money 112, node numbers and most times 32 |
| A deposit has an amount | `recordDeposit` counts what the token has for the vault beyond what is known |
| A withdrawal has an amount, and nobody is named who asks for it | Only the owner can ask for it. The largest amount means everything that is free, or what the token still has for the vault if its issuer destroyed some of it. `emergencyWithdraw` is the same withdrawal, with a secret |
| A reservation gets the next number | Its id comes from a salt, and the same salt is refused the second time. For a one-time payment, the token needs EIP-3009 |
| A one-time payment is collected in one step | The token pays it out, after it has asked the vault. The vault takes note at the next `release`. Until then, `recordDeposit` counts too little |
| A new node gets the next number | The request can say which number it expects, and is refused if it is another one |
| A payment from a stream has any amount | The amount is a number of units, and the seller shows the hash for them |
| The token always pays | If the token refuses, the request is refused |
| Every counter says how much was used | It says how much is left (`OneWalk`) |

The rules know nothing of lists of calls, of new hashes for secrets (`setStopHash`), of other tokens in the vault, and of gas.
