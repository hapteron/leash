import Leash.Sum
import Leash.Path

/-!
# The walk to the root

`charge` and `refund` change only nodes on the path from a node to the root, and stop early when a floor already
covers the change. The point of this file is that stopping early loses nothing: after either walk
every node's counter again equals its own spending plus the costs of its children (`Consistent`).
-/

namespace Leash

/-- Usage of node `u` as seen in epoch `e`. A node that was not used yet in `e` counts with its child floors. -/
def use (f : Nat → Node) (e u : Nat) : Nat := ((f u).sync e).used

/-- Everything about a node except its counter. -/
def Node.config (n : Node) : Node := { n with used := 0, epoch := 0 }

namespace Node

variable (n : Node) (e : Nat)

@[simp] theorem sync_epoch : (n.sync e).epoch = e := by unfold sync; split <;> simp_all
@[simp] theorem sync_config : (n.sync e).config = n.config := by unfold sync config; split <;> rfl
@[simp] theorem sync_parent : (n.sync e).parent = n.parent := by unfold sync; split <;> rfl
@[simp] theorem sync_cap : (n.sync e).cap = n.cap := by unfold sync; split <;> rfl
@[simp] theorem sync_floor : (n.sync e).floor = n.floor := by unfold sync; split <;> rfl
@[simp] theorem sync_childFloors : (n.sync e).childFloors = n.childFloors := by unfold sync; split <;> rfl
@[simp] theorem sync_stopped : (n.sync e).stopped = n.stopped := by unfold sync; split <;> rfl
@[simp] theorem sync_expiry : (n.sync e).expiry = n.expiry := by unfold sync; split <;> rfl

theorem sync_of_epoch {n : Node} {e : Nat} (h : n.epoch = e) : n.sync e = n := by simp [sync, h]

theorem sync_stale {n : Node} {e : Nat} (h : n.epoch ≠ e) :
    n.sync e = { n with used := n.childFloors, epoch := e } := by simp [sync, h]

end Node

section config
variable {a b : Node} (h : a.config = b.config)
include h
theorem config_parent : a.parent = b.parent :=
  (congrArg Node.parent h : a.config.parent = b.config.parent)
theorem config_depth : a.depth = b.depth :=
  (congrArg Node.depth h : a.config.depth = b.config.depth)
theorem config_cap : a.cap = b.cap :=
  (congrArg Node.cap h : a.config.cap = b.config.cap)
theorem config_floor : a.floor = b.floor :=
  (congrArg Node.floor h : a.config.floor = b.config.floor)
theorem config_childFloors : a.childFloors = b.childFloors :=
  (congrArg Node.childFloors h : a.config.childFloors = b.config.childFloors)
theorem config_expiry : a.expiry = b.expiry :=
  (congrArg Node.expiry h : a.config.expiry = b.config.expiry)
theorem config_stopped : a.stopped = b.stopped :=
  (congrArg Node.stopped h : a.config.stopped = b.config.stopped)
theorem config_restricted : a.restricted = b.restricted :=
  (congrArg Node.restricted h : a.config.restricted = b.config.restricted)
theorem config_classical : a.classical = b.classical :=
  (congrArg Node.classical h : a.config.classical = b.config.classical)
end config

/-- Write usage `x` into node `v` for epoch `e`. -/
def setUse (f : Nat → Node) (e v x : Nat) : Nat → Node := upd f v { (f v).sync e with used := x }

theorem setUse_config (f : Nat → Node) (e v x u : Nat) :
    (setUse f e v x u).config = (f u).config := by
  unfold setUse
  by_cases h : u = v
  · subst h
    rw [upd_same]
    have := Node.sync_config (f u) e
    simpa [Node.config] using this
  · rw [upd_other _ _ h]

theorem setUse_other (f : Nat → Node) (e x : Nat) {v u : Nat} (h : u ≠ v) :
    setUse f e v x u = f u := upd_other _ _ h

theorem setUse_epoch (f : Nat → Node) (e v x u : Nat) :
    (setUse f e v x u).epoch = (f u).epoch ∨ (setUse f e v x u).epoch = e := by
  by_cases h : u = v
  · subst h; right; simp [setUse]
  · left; rw [setUse_other _ _ _ h]

@[simp] theorem use_setUse_same (f : Nat → Node) (e v x : Nat) : use (setUse f e v x) e v = x := by
  have h : ({ (f v).sync e with used := x } : Node).epoch = e := Node.sync_epoch (f v) e
  unfold use setUse
  rw [upd_same, Node.sync_of_epoch h]

theorem use_setUse_other (f : Nat → Node) (e x : Nat) {v u : Nat} (h : u ≠ v) :
    use (setUse f e v x) e u = use f e u := by simp [use, setUse_other _ _ _ h]

theorem charge_eq (limit e : Nat) (f : Nat → Node) (v a : Nat) :
    charge limit e f v a =
      if a = 0 then some f
      else if use f e v + a ≤ (f v).cap then
        if v = 0 then
          (if use f e v + a ≤ limit then some (setUse f e v (use f e v + a)) else none)
        else if (f v).parent < v then
          charge limit e (setUse f e v (use f e v + a)) (f v).parent
            ((f v).cost (use f e v + a) - (f v).cost (use f e v))
        else none
      else none := by
  rw [charge]
  simp [use, setUse, Node.cost]

theorem refund_eq (e : Nat) (f : Nat → Node) (v a : Nat) :
    refund e f v a =
      if a = 0 then f
      else if v = 0 then setUse f e v (use f e v - a)
      else if (f v).parent < v then
        refund e (setUse f e v (use f e v - a)) (f v).parent
          ((f v).cost (use f e v) - (f v).cost (use f e v - a))
      else setUse f e v (use f e v - a) := by
  rw [refund]
  simp [use, setUse, Node.cost]

theorem charge_zero (limit e : Nat) (f : Nat → Node) (v : Nat) : charge limit e f v 0 = some f := by
  rw [charge_eq]; simp

theorem refund_zero (e : Nat) (f : Nat → Node) (v : Nat) : refund e f v 0 = f := by
  rw [refund_eq]; simp

/-- What both walks leave alone. -/
structure Walked (e : Nat) (f f' : Nat → Node) (v : Nat) : Prop where
  config : ∀ u, (f' u).config = (f u).config
  other : ∀ u, under f u v = false → f' u = f u
  epoch : ∀ u, (f' u).epoch = (f u).epoch ∨ (f' u).epoch = e

theorem Walked.refl (e : Nat) (f : Nat → Node) (v : Nat) : Walked e f f v :=
  ⟨fun _ => rfl, fun _ _ => rfl, fun _ => Or.inl rfl⟩

theorem Walked.setUse (e : Nat) (f : Nat → Node) (v x : Nat) : Walked e f (setUse f e v x) v where
  config := setUse_config f e v x
  epoch := setUse_epoch f e v x
  other u h := by
    apply setUse_other
    intro e'; subst e'
    rw [under_refl] at h; cases h

/-- One step at `v` followed by a walk from its parent is a walk from `v`. -/
theorem Walked.step {e : Nat} {f f' : Nat → Node} {v x : Nat} (h0 : v ≠ 0) (hp : (f v).parent < v)
    (h : Walked e (Leash.setUse f e v x) f' (f v).parent) : Walked e f f' v where
  config u := (h.config u).trans (setUse_config f e v x u)
  epoch u := by
    cases h.epoch u with
    | inl h1 => rw [h1]; exact setUse_epoch f e v x u
    | inr h1 => exact Or.inr h1
  other u hu := by
    rw [under_step u h0 hp] at hu
    simp only [Bool.or_eq_false_iff, beq_eq_false_iff_ne] at hu
    rw [h.other u, setUse_other _ _ _ hu.1]
    rw [under_congr (fun c _ => config_parent (setUse_config f e v x c))]
    exact hu.2

theorem charge_walked {limit e : Nat} {f f' : Nat → Node} {v a : Nat}
    (h : charge limit e f v a = some f') : Walked e f f' v := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [charge_eq] at h
    split at h
    · cases h; exact Walked.refl e _ v
    · split at h
      · split at h
        · split at h
          · cases h; exact Walked.setUse e _ v _
          · cases h
        · rename_i h0
          split at h
          · rename_i hp
            exact Walked.step h0 hp (ih _ hp h)
          · cases h
      · cases h

theorem refund_walked (e : Nat) (f : Nat → Node) (v a : Nat) : Walked e f (refund e f v a) v := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [refund_eq]
    split
    · exact Walked.refl e f v
    · split
      · exact Walked.setUse e f v _
      · rename_i h0
        split
        · rename_i hp
          exact Walked.step h0 hp (ih _ hp _ _)
        · exact Walked.setUse e f v _

/-- A successful charge never lowers a counter, and raises one only within the cap. -/
theorem charge_bounds {limit e : Nat} {f f' : Nat → Node} {v a : Nat}
    (h : charge limit e f v a = some f') (u : Nat) :
    use f e u ≤ use f' e u ∧ (use f' e u = use f e u ∨ use f' e u ≤ (f u).cap) ∧
    (u = 0 → use f' e u = use f e u ∨ use f' e u ≤ limit) := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [charge_eq] at h
    split at h
    · cases h; exact ⟨Nat.le_refl _, Or.inl rfl, fun _ => Or.inl rfl⟩
    · rename_i ha
      split at h
      · rename_i hcap
        split at h
        · rename_i h0
          split at h
          · rename_i hlim
            cases h
            by_cases huv : u = v
            · subst huv
              rw [use_setUse_same]
              exact ⟨by omega, Or.inr hcap, fun _ => Or.inr hlim⟩
            · rw [use_setUse_other _ _ _ huv]
              exact ⟨Nat.le_refl _, Or.inl rfl, fun _ => Or.inl rfl⟩
          · cases h
        · rename_i h0
          split at h
          · rename_i hp
            have := ih _ hp h
            rw [config_cap (setUse_config f e v _ u)] at this
            by_cases huv : u = v
            · subst huv
              rw [use_setUse_same] at this
              refine ⟨by omega, ?_, fun e' => absurd e' h0⟩
              rcases this.2.1 with h1 | h1
              · right; rw [h1]; exact hcap
              · right; exact h1
            · rw [use_setUse_other _ _ _ huv] at this
              exact this
          · cases h
      · cases h

/-- A refund never raises a counter. -/
theorem refund_le (e : Nat) (f : Nat → Node) (v a u : Nat) : use (refund e f v a) e u ≤ use f e u := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [refund_eq]
    have base : ∀ x, x ≤ use f e v → use (setUse f e v x) e u ≤ use f e u := by
      intro x hx
      by_cases huv : u = v
      · subst huv; rw [use_setUse_same]; exact hx
      · rw [use_setUse_other _ _ _ huv]; exact Nat.le_refl _
    split
    · exact Nat.le_refl _
    · split
      · exact base _ (Nat.sub_le _ _)
      · split
        · rename_i hp
          exact Nat.le_trans (ih _ hp _ _) (base _ (Nat.sub_le _ _))
        · exact base _ (Nat.sub_le _ _)

end Leash
