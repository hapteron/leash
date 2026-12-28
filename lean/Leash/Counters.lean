import Leash.Walk

/-!
# The counters are consistent

`own v` is what node `v` itself has spent or reserved in the epoch in question.
The counters are consistent when, for every node,

  `use u = own u + Σ over children c of max (floor c) (use c)`.

`charge` and `refund` both keep this equation, even though they usually stop before the root.
-/

namespace Leash

/-- Sum of `h c` over the children `c` of `u`. The root is stored as its own parent, hence `c ≠ 0`. -/
def childSum (f : Nat → Node) (n u : Nat) (h : Nat → Nat) : Nat :=
  sum n (fun c => if c ≠ 0 ∧ (f c).parent = u then h c else 0)

/-- Node `c` was stopped in an epoch before `e`. -/
def stoppedBefore (f : Nat → Node) (stoppedAt : Nat → Nat) (e c : Nat) : Bool :=
  (f c).stopped && decide (stoppedAt c < e)

/-- What child `c` costs its parent in epoch `e`. A child stopped in an earlier epoch costs nothing. -/
def childCost (f : Nat → Node) (stoppedAt : Nat → Nat) (e c : Nat) : Nat :=
  if stoppedBefore f stoppedAt e c then 0 else (f c).cost (use f e c)

/-- The counters are consistent, except that node `v` still has `x` to add and `y` to take away. -/
def Consistent (f : Nat → Node) (n e : Nat) (own stoppedAt : Nat → Nat) (v x y : Nat) : Prop :=
  ∀ u, u < n → use f e u + (if u = v then x else 0)
    = own u + childSum f n u (childCost f stoppedAt e) + (if u = v then y else 0)

theorem childSum_congr {f g : Nat → Node} {n u : Nat} {s t : Nat → Nat}
    (hpar : ∀ c, c < n → c ≠ 0 → (g c).parent = (f c).parent)
    (h : ∀ c, c < n → c ≠ 0 → (f c).parent = u → s c = t c) : childSum g n u s = childSum f n u t := by
  apply sum_congr
  intro c hc
  by_cases h0 : c = 0
  · simp [h0]
  · rw [hpar c hc h0]
    by_cases hp : (f c).parent = u
    · simp [h0, hp, h c hc h0 hp]
    · simp [hp]

/-- Changing one child changes its parent's sum by the same amount. -/
theorem childSum_change {f g : Nat → Node} {n v : Nat} {s t : Nat → Nat} (hv : v < n) (h0 : v ≠ 0)
    (hpar : ∀ c, c < n → c ≠ 0 → (g c).parent = (f c).parent)
    (h : ∀ c, c < n → c ≠ v → s c = t c) :
    childSum g n (f v).parent s + t v = childSum f n (f v).parent t + s v := by
  have := sum_change (f := fun c => if c ≠ 0 ∧ (g c).parent = (f v).parent then s c else 0)
    (g := fun c => if c ≠ 0 ∧ (f c).parent = (f v).parent then t c else 0) hv ?_
  · simpa [childSum, h0, hpar v hv h0] using this
  · intro c hc hcv
    by_cases hc0 : c = 0
    · simp [hc0]
    · simp [hpar c hc hc0, h c hc hcv]

theorem childSum_le {f : Nat → Node} {n u : Nat} {s t : Nat → Nat}
    (h : ∀ c, c < n → c ≠ 0 → (f c).parent = u → s c ≤ t c) : childSum f n u s ≤ childSum f n u t := by
  apply sum_le
  intro c hc
  by_cases hp : c ≠ 0 ∧ (f c).parent = u
  · simp [hp, h c hc hp.1 hp.2]
  · simp [hp]

theorem stoppedBefore_congr {f g : Nat → Node} {stoppedAt : Nat → Nat} {e c : Nat}
    (h : (g c).stopped = (f c).stopped) : stoppedBefore g stoppedAt e c = stoppedBefore f stoppedAt e c := by simp [stoppedBefore, h]

/-- Move one remaining difference from `v` to its parent. Everything about `charge`, `refund`,
adding nodes and changing floors comes down to this step. -/
theorem Consistent.move {f g : Nat → Node} {n e v x y x' y' : Nat} {own stoppedAt : Nat → Nat}
    (hv : v < n) (ho : v ≠ 0 → (f v).parent < v)
    (hpar : ∀ c, (g c).parent = (f c).parent)
    (huse : ∀ c, c ≠ v → use g e c = use f e c)
    (hchildCost : ∀ c, c ≠ v → childCost g stoppedAt e c = childCost f stoppedAt e c)
    (hv1 : use g e v + y = use f e v + x)
    (hv2 : childCost g stoppedAt e v + y' = childCost f stoppedAt e v + x')
    (h : Consistent f n e own stoppedAt v x y) :
    (v = 0 → Consistent g n e own stoppedAt 0 0 0) ∧ (v ≠ 0 → Consistent g n e own stoppedAt (f v).parent x' y') := by
  have self : ∀ u, u < n → (v = 0 ∨ (f v).parent ≠ u) →
      childSum g n u (childCost g stoppedAt e) = childSum f n u (childCost f stoppedAt e) := by
    intro u _ hne
    apply childSum_congr (fun c _ _ => hpar c)
    intro c _ hc0 hcp
    apply hchildCost
    intro hcv
    subst hcv
    rcases hne with h1 | h1
    · exact hc0 h1
    · exact h1 hcp
  constructor
  · intro h0 u hu
    have hu' := h u hu
    rw [self u hu (Or.inl h0)]
    by_cases huv : u = v
    · subst huv; simp at hu' ⊢; omega
    · rw [huse u huv]; simp [huv] at hu'; simpa using hu'
  · intro h0 u hu
    have hp := ho h0
    have hu' := h u hu
    by_cases huv : u = v
    · subst huv
      have hne : (f u).parent ≠ u := by omega
      rw [self u hu (Or.inr hne)]
      have hne' : u ≠ (f u).parent := fun e => hne e.symm
      simp [hne'] at hu' ⊢
      omega
    · rw [huse u huv]
      by_cases hup : u = (f v).parent
      · subst hup
        have := childSum_change (f := f) (g := g) (s := childCost g stoppedAt e) (t := childCost f stoppedAt e) hv h0
          (fun c _ _ => hpar c) (fun c _ hcv => hchildCost c hcv)
        simp [huv] at hu' ⊢
        omega
      · rw [self u hu (Or.inr (fun e => hup e.symm))]
        simp [huv, hup] at hu' ⊢
        exact hu'

theorem childCost_not_before {f : Nat → Node} {stoppedAt : Nat → Nat} {e c : Nat} (h : stoppedBefore f stoppedAt e c = false) :
    childCost f stoppedAt e c = (f c).cost (use f e c) := by simp [childCost, h]

theorem setUse_childCost_other (f : Nat → Node) (stoppedAt : Nat → Nat) (e x : Nat) {v c : Nat} (h : c ≠ v) :
    childCost (setUse f e v x) stoppedAt e c = childCost f stoppedAt e c := by
  simp [childCost, stoppedBefore, setUse_other _ _ _ h, use_setUse_other _ _ _ h]

theorem setUse_childCost_same {f : Nat → Node} {stoppedAt : Nat → Nat} {e v : Nat} (x : Nat)
    (h : stoppedBefore f stoppedAt e v = false) :
    childCost (setUse f e v x) stoppedAt e v = (f v).cost x := by
  have hc := setUse_config f e v x v
  rw [childCost_not_before ((stoppedBefore_congr (config_stopped hc)).trans h), use_setUse_same]
  simp [Node.cost, config_floor hc]

theorem Consistent.done {f : Nat → Node} {n e v w : Nat} {own stoppedAt : Nat → Nat}
    (h : Consistent f n e own stoppedAt v 0 0) : Consistent f n e own stoppedAt w 0 0 := by
  intro u hu; have := h u hu; simpa using this

/-- **Stopping early is safe when adding.** If `v` still has `a` to add, a successful `charge` makes the counters of
all nodes consistent. -/
theorem charge_consistent {limit e n : Nat} {f f' : Nat → Node} {own stoppedAt : Nat → Nat} {v a : Nat}
    (ho : Ordered f n) (hv : v < n) (hl : ∀ u, under f u v = true → stoppedBefore f stoppedAt e u = false)
    (hb : Consistent f n e own stoppedAt v a 0) (h : charge limit e f v a = some f') :
    Consistent f' n e own stoppedAt 0 0 0 := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [charge_eq] at h
    split at h
    · rename_i ha; subst ha; cases h; exact hb.done
    · split at h
      · have mv := hb.move (g := setUse f e v (use f e v + a))
          (x' := (f v).cost (use f e v + a) - (f v).cost (use f e v)) (y' := 0) hv
          (fun h0 => ho v (by omega) hv)
          (fun c => config_parent (setUse_config f e v _ c))
          (fun c hc => use_setUse_other f e _ hc)
          (fun c hc => setUse_childCost_other f stoppedAt e _ hc)
          (by rw [use_setUse_same]; omega)
          (by
            rw [setUse_childCost_same _ (hl v (under_refl v)), childCost_not_before (hl v (under_refl v))]
            simp only [Node.cost]; omega)
        split at h
        · rename_i h0
          split at h
          · cases h; exact mv.1 h0
          · cases h
        · rename_i h0
          split at h
          · rename_i hp
            refine ih _ hp (f := setUse f e v (use f e v + a)) ?_ (by omega) ?_ (mv.2 h0) h
            · intro c hc hcn
              rw [config_parent (setUse_config f e v _ c)]; exact ho c hc hcn
            · intro u hu
              rw [stoppedBefore_congr (config_stopped (setUse_config f e v _ u))]
              rw [under_congr (fun c _ => config_parent (setUse_config f e v _ c))] at hu
              exact hl u (under_parent h0 hp hu)
          · cases h
      · cases h

/-- **Stopping early is safe when taking away.** If `v` still has `a` to take away, `refund` makes the counters of all
nodes consistent. -/
theorem refund_consistent {e n : Nat} {f : Nat → Node} {own stoppedAt : Nat → Nat} {v a : Nat}
    (ho : Ordered f n) (hv : v < n) (hl : ∀ u, under f u v = true → stoppedBefore f stoppedAt e u = false)
    (hb : Consistent f n e own stoppedAt v 0 a) : Consistent (refund e f v a) n e own stoppedAt 0 0 0 := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    have hge : a ≤ use f e v := by have := hb v hv; simp at this; omega
    rw [refund_eq]
    split
    · rename_i ha; subst ha; exact hb.done
    · have mv := hb.move (g := setUse f e v (use f e v - a))
          (x' := 0) (y' := (f v).cost (use f e v) - (f v).cost (use f e v - a)) hv
          (fun h0 => ho v (by omega) hv)
          (fun c => config_parent (setUse_config f e v _ c))
          (fun c hc => use_setUse_other f e _ hc)
          (fun c hc => setUse_childCost_other f stoppedAt e _ hc)
          (by rw [use_setUse_same]; omega)
          (by
            rw [setUse_childCost_same _ (hl v (under_refl v)), childCost_not_before (hl v (under_refl v))]
            simp only [Node.cost]; omega)
      split
      · rename_i h0; exact mv.1 h0
      · rename_i h0
        have hp := ho v (by omega) hv
        rw [ite_eq_left hp]
        refine ih _ hp (f := setUse f e v (use f e v - a)) ?_ (by omega) ?_ (mv.2 h0)
        · intro c hc hcn
          rw [config_parent (setUse_config f e v _ c)]; exact ho c hc hcn
        · intro u hu
          rw [stoppedBefore_congr (config_stopped (setUse_config f e v _ u))]
          rw [under_congr (fun c _ => config_parent (setUse_config f e v _ c))] at hu
          exact hl u (under_parent h0 hp hu)

end Leash
