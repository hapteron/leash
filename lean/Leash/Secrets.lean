import Leash.Path

/-!
# Hashes that somebody copies

The vault stores the hash of the secret that stops a node, and everybody can read it. Whoever adds a node also chooses this hash,
and could copy the one of another node, or that of the emergency secret. If somebody then stops the new node with the secret that
fits, everybody knows this secret.

So the hash is made from the purpose of the secret too, and for a node from the number of its parent. This file shows that this is
enough: a copied hash only fits where the one who copied it could have stopped the other node anyway.

The hash function is taken as one without collisions. The rest of the rules knows no secrets: `stopWithSecret` in `Spec.lean` is a
request that somebody makes who has the right one.
-/

namespace Leash

/-- What a secret is for. -/
inductive Purpose where
  /-- to stop a node with this parent; the parent of the root is 0 -/
  | stop (parent : Nat)
  /-- to send all free money to the emergency address -/
  | emergency
  /-- to collect a one-time payment -/
  | payment
  deriving DecidableEq

/-- A hash function without collisions. -/
structure SecretHash (Secret Hash : Type) where
  of : Purpose → Secret → Hash
  injective : ∀ {p q : Purpose} {s r : Secret}, of p s = of q r → p = q ∧ s = r

variable {Secret Hash : Type} (H : SecretHash Secret Hash) {f : Nat → Node} {n : Nat}

/-- **A copied hash gives no power.** Node `a` may choose the hash of a node below `p`, because `p` is `a` itself or below it. If the
secret of node `b` fits there, then `a` is above `b` and can stop it without any secret, or `a` and `b` are both the root. -/
theorem copied_hash_gives_no_power (ho : Ordered f n) (hroot : (f 0).parent = 0) {a p b : Nat} (hb : b < n)
    (ha : under f a p = true) {s : Secret} (h : H.of (.stop p) s = H.of (.stop (f b).parent) s) :
    (under f a b = true ∧ a ≠ b) ∨ (a = 0 ∧ b = 0) := by
  have hp : p = (f b).parent := by
    have := (H.injective h).1
    injection this
  subst hp
  by_cases h0 : b = 0
  · subst h0
    rw [hroot, under_zero] at ha
    exact Or.inr ⟨by simpa using ha, rfl⟩
  · have hlt := ho b (by omega) hb
    refine Or.inl ⟨under_parent h0 hlt ha, ?_⟩
    have := under_le ha
    omega

/-- Neither the emergency secret nor the secret of a payment ever stops a node, whatever hash was chosen for it. So nobody can be made
to give them away in this manner. -/
theorem other_secrets_stop_nothing (p : Nat) (s r : Secret) :
    H.of (.stop p) s ≠ H.of .emergency r ∧ H.of (.stop p) s ≠ H.of .payment r := by
  constructor <;> (intro h; cases (H.injective h).1)

end Leash
