import Leash.Caps

/-!
# What stolen keys can cost

`containment` adds up the caps of the nodes whose keys were stolen. That is often far too much: caps may add up to more than the node
above has, and floors keep a part of its budget for others. This file computes how much it can really be. It is the same calculation for
keys that somebody stole and for signatures that a quantum computer forged. It is about payments and reservations. With the key of the
owner, all free money can be withdrawn too.
-/

namespace Leash

/-- What can happen at or below a node in one epoch. -/
structure Risk where
  /-- the most that can be lost there -/
  lost : Nat
  /-- what stays guaranteed there to nodes whose keys are safe, and so cannot be lost elsewhere either -/
  kept : Nat

/-- With a stolen key, all of the cap can be lost, together with the nodes below. At any other node, it is what can be lost below the
children, and at most what the cap leaves after what is kept for the others. -/
def risk (f : Nat → Node) (n : Nat) (stolen : Nat → Bool) (cap : Nat → Nat) (u : Nat) : Risk :=
  if stolen u then ⟨cap u, 0⟩
  else
    let kept := sum n fun c => if _h : (c ≠ 0 ∧ (f c).parent = u) ∧ u < c ∧ c < n then
      (if (f c).stopped then 0 else max ((f c).floor - (risk f n stolen cap c).lost) (risk f n stolen cap c).kept) else 0
    ⟨min (sum n fun c => if _h : (c ≠ 0 ∧ (f c).parent = u) ∧ u < c ∧ c < n then (risk f n stolen cap c).lost else 0) (cap u - kept), kept⟩
termination_by n - u

/-- What child `c` keeps of its parent's budget for nodes whose keys are safe. -/
def keptFor (f : Nat → Node) (n : Nat) (stolen : Nat → Bool) (cap : Nat → Nat) (c : Nat) : Nat :=
  if (f c).stopped then 0 else max ((f c).floor - (risk f n stolen cap c).lost) (risk f n stolen cap c).kept

variable {f : Nat → Node} {n : Nat}

theorem risk_eq (ho : Ordered f n) (stolen : Nat → Bool) (cap : Nat → Nat) (u : Nat) :
    risk f n stolen cap u = if stolen u then ⟨cap u, 0⟩ else
      ⟨min (childSum f n u fun c => (risk f n stolen cap c).lost) (cap u - childSum f n u (keptFor f n stolen cap)),
        childSum f n u (keptFor f n stolen cap)⟩ := by
  have key : ∀ g : Nat → Nat, (sum n fun c => if _h : (c ≠ 0 ∧ (f c).parent = u) ∧ u < c ∧ c < n then g c else 0)
      = childSum f n u g := by
    intro g
    apply sum_congr
    intro c hc
    by_cases h : c ≠ 0 ∧ (f c).parent = u
    · have := ho c (by omega) hc
      have hu : u < c := by omega
      simp [h, hu, hc]
    · simp [h]
  rw [risk]
  split
  · rfl
  · have h1 := key fun c => (risk f n stolen cap c).lost
    have h2 := key (keptFor f n stolen cap)
    simp only [keptFor] at h2
    dsimp only
    rw [h1, h2]

/-- What was lost at or below `u`: what was committed by nodes at or below one whose key was stolen. -/
def lostAt (f : Nat → Node) (n : Nat) (stolen : Nat → Bool) (own : Nat → Nat) (u : Nat) : Nat :=
  total f n (fun v => if (List.range n).any (fun k => stolen k && under f k v) then own v else 0) u

theorem lostAt_le {e : Nat} {own stoppedAt cap : Nat → Nat} (stolen : Nat → Bool)
    (h : CountersOk f n e own stoppedAt) (hcap : ∀ u, u < n → use f e u ≤ cap u) :
    ∀ d u, n - u ≤ d → u < n → (∀ j, under f j u = true → j ≠ u → stolen j = false) →
      lostAt f n stolen own u ≤ (risk f n stolen cap u).lost
        ∧ lostAt f n stolen own u + (risk f n stolen cap u).kept ≤ use f e u := by
  intro d
  induction d with
  | zero => intro u hd hu; omega
  | succ d ih =>
    intro u hd hu habove
    have hle : ∀ c, lostAt f n stolen own c ≤ total f n own c := by
      intro c; apply total_mono; intro v _; split <;> omega
    rw [risk_eq h.order]
    cases hs : stolen u with
    | true =>
      simp only [ite_true]
      have := Nat.le_trans (hle u) (h.total_le_use hu)
      exact ⟨Nat.le_trans this (hcap u hu), this⟩
    | false =>
      simp only [Bool.false_eq_true, ite_false]
      -- the node itself lost nothing
      have hself : (if (List.range n).any (fun k => stolen k && under f k u) then own u else 0) = 0 := by
        rw [ite_eq_right]
        intro hany
        rw [List.any_eq_true] at hany
        obtain ⟨k, _, hk⟩ := hany
        simp only [Bool.and_eq_true] at hk
        by_cases hku : k = u
        · rw [hku, hs] at hk; cases hk.1
        · rw [habove k hk.2 hku] at hk; cases hk.1
      have hsplit : lostAt f n stolen own u = childSum f n u (lostAt f n stolen own) := by
        unfold lostAt; rw [total_split h.order _ hu, hself, Nat.zero_add]
      have hchild : ∀ c, c < n → c ≠ 0 → (f c).parent = u → lostAt f n stolen own c ≤ (risk f n stolen cap c).lost
          ∧ lostAt f n stolen own c + (risk f n stolen cap c).kept ≤ use f e c := by
        intro c hc h0 hp
        have hlt := h.order c (by omega) hc
        apply ih c (by omega) hc
        intro j hj hne
        rw [under_step j h0 hlt] at hj
        simp only [Bool.or_eq_true, beq_iff_eq] at hj
        rcases hj with hj | hj
        · exact absurd hj hne
        · rw [hp] at hj
          by_cases hju : j = u
          · rw [hju]; exact hs
          · exact habove j hj hju
      have hsum : childSum f n u (lostAt f n stolen own) + childSum f n u (keptFor f n stolen cap)
          ≤ childSum f n u (childCost f stoppedAt e) := by
        unfold childSum
        rw [← sum_add]
        apply sum_le
        intro c hc
        by_cases hp : c ≠ 0 ∧ (f c).parent = u
        · simp only [ite_eq_left hp]
          have h1 := hchild c hc hp.1 hp.2
          have h2 := Nat.le_trans (hle c) (h.total_le_childCost hc)
          unfold keptFor
          cases hst : (f c).stopped with
          | true => simp; exact h2
          | false =>
            have : childCost f stoppedAt e c = max (f c).floor (use f e c) := by
              simp [childCost, stoppedBefore, hst, Node.cost]
            rw [this]; simp; omega
        · simp only [ite_eq_right hp]; omega
      have heq := h.eq hu
      have := hcap u hu
      rw [hsplit]
      refine ⟨Nat.le_min.2 ⟨childSum_le fun c hc h0 hp => (hchild c hc h0 hp).1, by omega⟩, by omega⟩

/-- **What stolen keys can cost.** Everything that was committed in this epoch by nodes whose key was stolen, and by nodes below them, is at
most `risk` at the root. For a past epoch, take the last state of that epoch. At the beginning of an epoch, with enough money and if all
nodes in `stolen` are active, this much can really be lost: `Examples.lean` shows it for one tree, and it was so in all random trees
that were tried. Otherwise it can be less. Withdrawals with the key of the owner are not counted here. -/
theorem loss_at_risk {w : State} (hw : Reachable w) (stolen : Nat → Bool) :
    sum w.tree.size (fun v => if (List.range w.tree.size).any (fun k => stolen k && under w.tree.node k v)
      then w.own v w.epoch else 0)
      ≤ (risk w.tree.node w.tree.size stolen (fun u => max (w.peak u w.epoch) (w.tree.node u).cap) 0).lost := by
  have hi := hw.inv (Nat.le_refl _)
  have h := (lostAt_le (cap := fun u => max (w.peak u w.epoch) (w.tree.node u).cap) stolen hi.countersOk
    hi.capped w.tree.size 0 (by omega) hi.shape.pos
    (by intro j hj hne; exact absurd (by have := under_le hj; omega) hne)).1
  refine Nat.le_trans (Nat.le_of_eq ?_) h
  unfold lostAt total
  apply sum_congr
  intro v hv
  rw [ite_eq_left (root_above hi.shape.order hv)]

/-- It is never more than one cap, however many keys were stolen below. -/
theorem risk_le_cap (ho : Ordered f n) (stolen : Nat → Bool) (cap : Nat → Nat) (u : Nat) :
    (risk f n stolen cap u).lost ≤ cap u := by
  rw [risk_eq ho]; split
  · exact Nat.le_refl _
  · exact Nat.le_trans (Nat.min_le_right _ _) (Nat.sub_le _ _)

/-! ### Forged signatures -/

/-- **Quantum containment.** Suppose every classical signature can be forged. Everything that was then committed in this epoch by nodes that
are classical now, and by nodes below them, is at most `risk` with these nodes. -/
theorem quantum_containment {w : State} (hw : Reachable w) :
    sum w.tree.size (fun v =>
      if (List.range w.tree.size).any (fun c => (w.tree.node c).classical && under w.tree.node c v)
      then w.own v w.epoch else 0)
      ≤ (risk w.tree.node w.tree.size (fun c => (w.tree.node c).classical)
          (fun u => max (w.peak u w.epoch) (w.tree.node u).cap) 0).lost :=
  loss_at_risk hw _

theorem risk_none (ho : Ordered f n) {stolen : Nat → Bool} (cap : Nat → Nat) (h : ∀ u, u < n → stolen u = false) :
    ∀ d u, n - u ≤ d → u < n → (risk f n stolen cap u).lost = 0 := by
  intro d
  induction d with
  | zero => intro u hd hu; omega
  | succ d ih =>
    intro u hd hu
    rw [risk_eq ho, h u hu]
    simp only [Bool.false_eq_true, ite_false]
    have : childSum f n u (fun c => (risk f n stolen cap c).lost) = 0 := by
      apply sum_eq_zero
      intro c hc
      by_cases hp : c ≠ 0 ∧ (f c).parent = u
      · have := ho c (by omega) hc
        rw [ite_eq_left hp]; exact ih c (by omega) hc
      · rw [ite_eq_right hp]
    omega

/-- **With post-quantum keys only, forged signatures cost nothing.** -/
theorem pq_only_loses_nothing {w : State} (hw : Reachable w) (hq : w.tree.pqOnly = true) (cap : Nat → Nat) :
    (risk w.tree.node w.tree.size (fun c => (w.tree.node c).classical) cap 0).lost = 0 := by
  have hi := (hw.inv (Nat.le_refl _)).shape
  exact risk_none hi.order cap (hw.kinds.2 hq) w.tree.size 0 (by omega) hi.pos

end Leash
