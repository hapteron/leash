import Leash.Path

/-!
# Hashes that somebody copies

The vault stores the hash of the secret that stops a node, and everybody can read it. Whoever adds a node also chooses this hash,
and could copy the one of another node, also from another vault, or that of an emergency secret. If somebody then stops the new node
with the secret that fits, everybody knows this secret.

So the hash is made from the purpose of the secret too, and for a node from its vault and the number of its parent. This file shows that
this is enough: a copied hash only fits where the one who copied it could have stopped the other node anyway.

The hash function is taken as one without collisions. The rest of the rules knows no secrets: `stopWithSecret` in `Spec.lean` is a
request that somebody makes who has the right one.
-/

namespace Leash

/-- What a secret is for. -/
inductive Purpose where
  /-- to stop node 0. This hash is one of the settings of a vault, which determine its address. So it cannot contain the address. -/
  | stopRoot
  /-- to stop a node with this parent, in this vault. A vault is an address on a chain. -/
  | stop (vault parent : Nat)
  /-- to send all free money to the emergency address -/
  | emergency
  /-- to collect a one-time payment -/
  | payment
  deriving DecidableEq

/-- A hash function without collisions. -/
structure SecretHash (Secret Hash : Type) where
  of : Purpose → Secret → Hash
  injective : ∀ {p q : Purpose} {s r : Secret}, of p s = of q r → p = q ∧ s = r

variable {Secret Hash : Type} (H : SecretHash Secret Hash)

/-- What the secret of node `b` is for, in vault `x` with the nodes `f`. -/
def stopPurpose (x : Nat) (f : Nat → Node) (b : Nat) : Purpose := if b = 0 then .stopRoot else .stop x (f b).parent

/-- **A copied hash gives no power.** In vault `x`, node `a` may choose the hash of a node below `p`, because `p` is `a` itself or below
it. If the secret of node `b` of vault `y` fits there, then it is the same vault, and `a` is above `b` and can stop it without any
secret. -/
theorem copied_hash_gives_no_power {f : Nat → Nat → Node} {n : Nat → Nat} (ho : ∀ y, Ordered (f y) (n y)) {x y a p b : Nat}
    (hb : b < n y) (ha : under (f x) a p = true) {s : Secret} (h : H.of (.stop x p) s = H.of (stopPurpose y (f y) b) s) :
    x = y ∧ under (f y) a b = true ∧ a ≠ b := by
  have h1 := (H.injective h).1
  unfold stopPurpose at h1
  split at h1
  · cases h1
  · rename_i h0
    injection h1 with hx hp
    subst hx; subst hp
    have hlt := ho x b (by omega) hb
    refine ⟨rfl, under_parent h0 hlt ha, ?_⟩
    have := under_le ha
    omega

/-- Neither an emergency secret, nor the secret of a payment, nor the one that stops node 0 of any vault ever stops another node, whatever
hash was chosen for it. So nobody can be made to give them away in this manner. -/
theorem other_secrets_stop_nothing (x p : Nat) (s r : Secret) : H.of (.stop x p) s ≠ H.of .emergency r
    ∧ H.of (.stop x p) s ≠ H.of .payment r ∧ H.of (.stop x p) s ≠ H.of .stopRoot r := by
  refine ⟨?_, ?_, ?_⟩ <;> (intro h; cases (H.injective h).1)

end Leash
