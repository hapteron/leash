# Rules and Proofs

The rules of LEASH for budgets, reservations and stopping are functions in Lean, all in [`Spec.lean`](Leash/Spec.lean).
`Tree.step` takes what a vault has stored, the time and one request, and either refuses or returns the new state. The theorems are
about this same function. They hold for every state that can be reached by any requests, in any order and with any keys. No
library is needed.

```sh
lake build                                  # checks all proofs, and the axioms behind the main results
lake exe runs SEED RUNS STEPS [one-time]    # random requests, with the right answers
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
| `Caps` | How much can be spent, by whom and over how long | `cap_holds`, `containment`, `loss_in_window`, `quantum_containment` |
| `Floors` | What a node can spend now, exactly, and that others cannot use up its floor | `pay_iff`, `floor_pays`, `floor_cannot_be_taken` |
| `Stop` | Stopping always works, cannot be undone and changes nothing for others | `stop_secret_always_works`, `stop_is_final`, `stop_affects_no_others` |
| `Money` | The vault has what it owes | `solvent`, `reservation_is_safe`, `no_early_release`, `refund_is_exact` |
| `Order` | Payments made at the same moment are accepted in every order or in none | `order_does_not_matter` |
| `Permissions` | Who can do what | `own_key_only`, `inactive_node_is_refused`, `only_allowed_payees`, `walks_are_short` |
| `OneWalk` | How the contract computes a payment: in one walk to the owner, from two numbers for each node in one word. The result is the same as that of the rules | `Tree.spendOnce_eq`, `leftWalk_eq`, `word_take`, `setLimits_same_floor` |
| `Secrets` | Why it does not help to copy the hash of a secret | `copied_hash_gives_no_power` |
| `Examples` | Small examples which show that the bounds are tight | `two_caps_happen` |

[`Audit.lean`](Audit.lean) lists the main results. `lake build` fails if one of them rests on anything but the three standard
axioms of Lean. [`Runs.lean`](Runs.lean) is the program that makes random requests for
[`Conformance.t.sol`](../contracts/test/Conformance.t.sol), which gives them to the contract and compares every answer.

Not part of the rules, and so not proven: signatures and who sends a request, how secrets are checked and replaced, lists of calls, the
hash chains of streams, tokens, gas, and the contracts themselves. `OneWalk` is about the way of computing, not about the code of the
contract.
