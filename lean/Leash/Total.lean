import Leash.Counters

/-!
# Subtree totals

`total u` adds up what all nodes at or below `u` have spent or reserved themselves. It is defined directly over
the subtree, with no reference to the counters, so a bound on it is a statement about money and not
about counters.
-/

namespace Leash

/-- Everything committed by the keys at or below `u`. -/
def total (f : Nat → Node) (n : Nat) (own : Nat → Nat) (u : Nat) : Nat :=
  sum n (fun v => if under f u v then own v else 0)

theorem sum_single {n u : Nat} (hu : u < n) (g : Nat → Nat) :
    sum n (fun v => if v = u then g v else 0) = g u := by
  have := sum_change (f := fun v => if v = u then g v else 0) (g := fun _ => 0) hu
    (by intro i _ hi; simp [hi])
  simp [sum_const_zero] at this
  exact this

/-- A node is at or below `u` exactly when it is `u` or at or below exactly one child of `u`. -/
theorem under_split {f : Nat → Node} {n : Nat} (ho : Ordered f n) (u x : Nat) {v : Nat} (hv : v < n) :
    (if under f u v then x else 0) = (if v = u then x else 0) +
      childSum f n u (fun c => if under f c v then x else 0) := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    by_cases h0 : v = 0
    · subst h0
      have : childSum f n u (fun c => if under f c 0 then x else 0) = 0 := by
        apply sum_eq_zero
        intro c _
        by_cases hc : c = 0 <;> simp [hc, under_zero]
      rw [this]
      by_cases hu : u = 0
      · subst hu; simp [under_refl]
      · have hu' : ¬ (0 = u) := fun e => hu e.symm
        simp [under_zero, hu, hu']
    · have hp := ho v (by omega) hv
      have hnp : under f v (f v).parent = false := by
        cases hh : under f v (f v).parent with
        | false => rfl
        | true => have := under_le hh; omega
      have ih' := ih _ hp (by omega)
      have split1 : childSum f n u (fun c => if under f c v then x else 0)
          = (if (f v).parent = u then x else 0)
            + childSum f n u (fun c => if under f c (f v).parent then x else 0) := by
        have e1 : childSum f n u (fun c => if under f c v then x else 0)
            = childSum f n u (fun c => (if c = v then x else 0)
                + (if under f c (f v).parent then x else 0)) := by
          apply childSum_congr (fun _ _ _ => rfl)
          intro c _ _ _
          rw [under_step c h0 hp]
          by_cases hcv : c = v
          · subst hcv; simp [hnp]
          · simp [hcv]
        rw [e1]
        have e2 : ∀ s t : Nat → Nat, childSum f n u (fun c => s c + t c) = childSum f n u s + childSum f n u t := by
          intro s t
          unfold childSum
          rw [← sum_add]
          apply sum_congr
          intro c _
          by_cases hc : c ≠ 0 ∧ (f c).parent = u <;> simp [hc]
        rw [e2]
        congr 1
        have : childSum f n u (fun c => if c = v then x else 0)
            = sum n (fun c => if c = v then (if (f v).parent = u then x else 0) else 0) := by
          apply sum_congr
          intro c _
          by_cases hcv : c = v
          · subst hcv; simp [h0]
          · simp [hcv]
        rw [this, sum_single hv (fun _ => if (f v).parent = u then x else 0)]
      rw [split1, ← ih', under_step u h0 hp]
      by_cases huv : u = v
      · subst huv; simp [hnp]
      · have : ¬ v = u := fun e => huv e.symm
        simp [huv, this]

/-- A subtree's total is the node's own spending plus its children's totals. -/
theorem total_split {f : Nat → Node} {n : Nat} (ho : Ordered f n) (own : Nat → Nat) {u : Nat}
    (hu : u < n) : total f n own u = own u + childSum f n u (total f n own) := by
  have e1 : total f n own u = sum n (fun v => (if v = u then own v else 0)
      + childSum f n u (fun c => if under f c v then own v else 0)) :=
    sum_congr fun v hv => under_split ho u (own v) hv
  rw [e1, sum_add, sum_single hu]
  congr 1
  unfold childSum
  rw [sum_comm]
  apply sum_congr
  intro c _
  by_cases hc : c ≠ 0 ∧ (f c).parent = u
  · simp [hc, total]
  · simp [hc, sum_const_zero]

/-- The counters are consistent, and nodes below one that was stopped earlier spent nothing. This is enough for a bound
on every total. -/
structure CountersOk (f : Nat → Node) (n e : Nat) (own stoppedAt : Nat → Nat) : Prop where
  order : Ordered f n
  consistent : Consistent f n e own stoppedAt 0 0 0
  belowStopped : ∀ c v, v < n → under f c v = true → stoppedBefore f stoppedAt e c = true → own v = 0

theorem CountersOk.eq {f : Nat → Node} {n e : Nat} {own stoppedAt : Nat → Nat} (h : CountersOk f n e own stoppedAt)
    {u : Nat} (hu : u < n) : use f e u = own u + childSum f n u (childCost f stoppedAt e) := by
  have := h.consistent u hu; simpa using this

theorem CountersOk.total_le_use {f : Nat → Node} {n e : Nat} {own stoppedAt : Nat → Nat}
    (h : CountersOk f n e own stoppedAt) {u : Nat} (hu : u < n) : total f n own u ≤ use f e u := by
  induction hk : n - u using Nat.strongRecOn generalizing u with
  | _ k ih =>
    rw [total_split h.order own hu, h.eq hu]
    apply Nat.add_le_add_left
    apply childSum_le
    intro c hc hc0 hcp
    have hlt := h.order c (by omega) hc
    by_cases hg : stoppedBefore f stoppedAt e c = true
    · have : total f n own c = 0 := by
        apply sum_eq_zero
        intro v hv
        cases hcv : under f c v with
        | false => simp
        | true => simp [h.belowStopped c v hv hcv hg]
      omega
    · have hg' : stoppedBefore f stoppedAt e c = false := by simpa using hg
      rw [childCost_not_before hg']
      have := ih (n - c) (by omega) hc rfl
      simp only [Node.cost]
      omega

theorem CountersOk.total_le_childCost {f : Nat → Node} {n e : Nat} {own stoppedAt : Nat → Nat}
    (h : CountersOk f n e own stoppedAt) {c : Nat} (hc : c < n) : total f n own c ≤ childCost f stoppedAt e c := by
  by_cases hg : stoppedBefore f stoppedAt e c = true
  · have : total f n own c = 0 := by
      apply sum_eq_zero
      intro v hv
      cases hcv : under f c v with
      | false => simp
      | true => simp [h.belowStopped c v hv hcv hg]
    omega
  · have hg' : stoppedBefore f stoppedAt e c = false := by simpa using hg
    rw [childCost_not_before hg']
    have := h.total_le_use hc
    simp only [Node.cost]
    omega

/-- What a child still has left is counted at its parent too. -/
theorem CountersOk.slack_up {f : Nat → Node} {n e s : Nat} {own stoppedAt : Nat → Nat}
    (h : CountersOk f n e own stoppedAt) {c : Nat} (hc : c < n) (h0 : c ≠ 0)
    (hs : total f n own c + s ≤ childCost f stoppedAt e c) :
    total f n own (f c).parent + s ≤ use f e (f c).parent := by
  have hlt := h.order c (by omega) hc
  have hp : (f c).parent < n := by omega
  rw [total_split h.order own hp, h.eq hp]
  have e1 := childSum_change (f := f) (g := f) (s := fun d => if d = c then total f n own d + s else total f n own d)
    (t := total f n own) hc h0 (fun _ _ _ => rfl) (fun d _ hd => by simp [hd])
  have e2 : childSum f n (f c).parent (fun d => if d = c then total f n own d + s else total f n own d)
      ≤ childSum f n (f c).parent (childCost f stoppedAt e) := by
    apply childSum_le
    intro d hd _ _
    by_cases hdc : d = c
    · subst hdc; simpa using hs
    · simp only [hdc, ite_false]; exact h.total_le_childCost hd
  simp at e1
  omega

/-- The unspent part of a node's floor is counted all the way up to the root. -/
theorem CountersOk.slack_root {f : Nat → Node} {n e s : Nat} {own stoppedAt : Nat → Nat}
    (h : CountersOk f n e own stoppedAt) {v : Nat} (hv : v < n)
    (hl : ∀ u, under f u v = true → stoppedBefore f stoppedAt e u = false)
    (hs : total f n own v + s ≤ use f e v) : total f n own 0 + s ≤ use f e 0 := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    by_cases h0 : v = 0
    · subst h0; exact hs
    · have hp := h.order v (by omega) hv
      refine ih _ hp (by omega) (fun u hu => hl u (under_parent h0 hp hu)) (h.slack_up hv h0 ?_)
      rw [childCost_not_before (hl v (under_refl v))]
      simp only [Node.cost]; omega

end Leash
