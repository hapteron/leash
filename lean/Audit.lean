import Lean
import Leash

/-!
# Audit

`#trust` fails the build if a theorem rests on anything but Lean's three standard axioms.
In particular it rejects `sorry` and `native_decide`.
-/

open Lean Elab Command

elab "#trust " ids:ident* : command => do
  for id in ids do
    let name ← liftCoreM <| realizeGlobalConstNoOverload id
    let axioms ← liftCoreM <| collectAxioms name
    for a in axioms do
      unless a == ``propext || a == ``Classical.choice || a == ``Quot.sound do
        throwErrorAt id "{name} rests on {a}"
    logInfoAt id m!"{name} ✓"

open Leash

-- every reachable state satisfies every invariant
#trust Reachable.inv charge_consistent refund_consistent
-- caps and losses
#trust cap_holds cap_holds_fixed loss_over_time loss_in_window containment
#trust loss_at_risk quantum_containment pq_only_loses_nothing
-- floors
#trust charge_iff pay_iff floor_pays floor_cannot_be_taken
-- stopping
#trust stop_secret_always_works ancestors_can_stop stop_is_final stopped_total stop_affects_no_others
#trust stop_frees_nothing_this_epoch stop_secret_only_stops
-- money
#trust solvent outflow_covered reservation_always_pays reservation_is_safe no_early_release refund_is_exact reserve_term
#trust never_more_than_reserved free_falls_only_by
-- what has to be possible, and what a request does
#trust owner_can_always_withdraw release_always_works setLimits_iff limits_can_always_be_lowered addNode_iff
#trust addNode_does setLimits_does setAuthority_does restrictPayees_does allowPayee_does reserve_does
-- order
#trust order_does_not_matter
-- how the contract computes a payment, and what it stores
#trust Tree.spendOnce_eq leftWalk_eq spendableLeft_eq Node.usedOf_left Left.take_needs_floor_le_cap
#trust word_read word_take word_take_root setLimits_same_floor
-- secrets
#trust copied_hash_gives_no_power other_secrets_stop_nothing
-- authority
#trust step_limits inactive_node_is_refused own_key_only only_allowed_payees walks_are_short
-- the bounds are tight
#trust Examples.two_caps_happen
