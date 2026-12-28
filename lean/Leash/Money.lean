import Leash.Stop

/-!
# Money

The contract always holds what it owes, a reservation cannot be taken back early, and money that was reserved
but not used costs the budget nothing.
-/

namespace Leash

/-- Tokens that leave the contract when a request is accepted. -/
def Op.outflow : Op → Nat
  | .withdraw a => a
  | .pay _ _ a => a
  | .claim _ q => q
  | _ => 0

/-- **Solvency.** What the contract holds is exactly its free money plus everything still reserved. -/
theorem solvent {w : State} (hw : Reachable w) :
    w.balance = w.tree.free + sum w.tree.reservationCount (fun i => (w.tree.reservation i).left) :=
  (hw.inv (Nat.le_refl _)).money.balance

/-- **No transfer can fail for lack of tokens.** -/
theorem outflow_covered {w w' : State} (hw : Reachable w) {now : Nat} {op : Op}
    (h : w.next now op = some w') : op.outflow ≤ w.balance := by
  have hs := solvent hw
  obtain ⟨_, t, hst, _⟩ := next_some h
  cases op with
  | withdraw a =>
    simp only [Tree.step] at hst
    split at hst
    · rename_i ha; simp only [Op.outflow]; omega
    · cases hst
  | pay v m a => have := (spend_some hst).1.2.2.1; simp only [Op.outflow]; omega
  | claim i q =>
    obtain ⟨⟨hi, _, hq, _⟩, _⟩ := step_claim_some hst
    have := le_sum (fun j => (w.tree.reservation j).left) hi
    simp only [Op.outflow]; omega
  | deposit _ | addNode _ _ _ _ _ _ | setLimits _ _ _ _ _ | setAuthority _ _ _ | restrictPayees _ _ _
  | allowPayee _ _ _ _ | stopNode _ _ | stopWithSecret _ | reserve _ _ _ _ _ | release _ _ => exact Nat.zero_le _

/-! ### Reservations belong to the payee until they are released -/

/-- **What is reserved is there for the payee.** Stopped nodes, empty budgets and withdrawals do not matter. A stream can be claimed as
long as nobody has released it, also after it has expired. A one-time payment can be collected until it expires, and only in whole. -/
theorem reservation_always_pays {w : State} {now i q : Nat} (ht : w.time ≤ now) (hi : i < w.tree.reservationCount)
    (hq : 0 < q) (hl : q ≤ (w.tree.reservation i).left)
    (h1 : (w.tree.reservation i).oneTime = true → q = (w.tree.reservation i).left ∧ now < (w.tree.reservation i).expiry) :
    ∃ w', w.next now (.claim i q) = some w' := by
  unfold State.next Tree.step
  simp only [ht, ite_true, ite_eq_left (And.intro hi (And.intro hq (And.intro hl h1)))]
  exact ⟨_, rfl⟩

/-- **Nobody else can change a reservation.** Only a claim on it or its release changes it; no signature of the
owner or of any node does. -/
theorem reservation_is_safe {t t' : Tree} {now i : Nat} {op : Op} (h : t.step now op = some t') (hi : i < t.reservationCount)
    (h1 : ∀ q, op ≠ .claim i q) (h2 : ∀ ok, op ≠ .release i ok) : i < t'.reservationCount ∧ t'.reservation i = t.reservation i := by
  cases op with
  | deposit a => simp only [Tree.step] at h; cases h; exact ⟨hi, rfl⟩
  | withdraw a => simp only [Tree.step] at h; split at h <;> cases h; exact ⟨hi, rfl⟩
  | addNode s p c f x cl => obtain ⟨_, g, _, ht⟩ := addNode_some h; subst ht; exact ⟨hi, rfl⟩
  | setLimits s v c f x =>
    by_cases h0 : v = 0
    · subst h0; obtain ⟨_, _, _, ht⟩ := setLimits_root_some h; subst ht; exact ⟨hi, rfl⟩
    · obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 h; subst ht; exact ⟨hi, rfl⟩
  | setAuthority s v cl => obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl; subst ht; exact ⟨hi, rfl⟩
  | restrictPayees s v on => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl; subst ht; exact ⟨hi, rfl⟩
  | allowPayee s v m ok => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl; subst ht; exact ⟨hi, rfl⟩
  | stopNode s v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; exact ⟨hi, rfl⟩
  | stopWithSecret v => obtain ⟨_, ht⟩ := step_stopWithSecret_some h; subst ht; exact ⟨hi, rfl⟩
  | pay v m a =>
    have := spend_rest h
    exact ⟨by rw [this.2.2.1]; exact hi, by rw [this.2.2.2.1]⟩
  | reserve v m a expiry one =>
    obtain ⟨t1, _, ht⟩ := step_reserve_some h
    subst ht
    exact ⟨Nat.lt_succ_of_lt hi, upd_other _ _ (by omega)⟩
  | claim j q =>
    obtain ⟨_, ht⟩ := step_claim_some h
    subst ht
    have hij : i ≠ j := fun hh => h1 q (by rw [hh])
    exact ⟨hi, upd_other _ _ hij⟩
  | release j ok =>
    obtain ⟨_, ht⟩ := step_release_some h
    subst ht
    have hij : i ≠ j := fun hh => h2 ok (by rw [hh])
    exact ⟨hi, upd_other _ _ hij⟩

/-- What payees receive from reservation `i` with this request. -/
def Op.claimed (i : Nat) : Op → Nat
  | .claim j q => if j = i then q else 0
  | _ => 0

theorem claimed_step {t t' : Tree} {now i : Nat} {op : Op} (h : t.step now op = some t') (hi : i < t.reservationCount) :
    i < t'.reservationCount ∧ op.claimed i + (t'.reservation i).left ≤ (t.reservation i).left := by
  by_cases h1 : ∃ q, op = .claim i q
  · obtain ⟨q, rfl⟩ := h1
    obtain ⟨hc, ht⟩ := step_claim_some h
    subst ht; simp [Op.claimed]; omega
  · by_cases h2 : ∃ ok, op = .release i ok
    · obtain ⟨ok, rfl⟩ := h2
      obtain ⟨_, ht⟩ := step_release_some h
      subst ht; simp [Op.claimed]; omega
    · have := reservation_is_safe h hi (fun q hq => h1 ⟨q, hq⟩) (fun ok hk => h2 ⟨ok, hk⟩)
      refine ⟨this.1, ?_⟩
      rw [this.2]
      have : op.claimed i = 0 := by
        cases op with
        | claim j q => simp only [Op.claimed]; rw [ite_eq_right]; intro hj; subst hj; exact h1 ⟨q, rfl⟩
        | _ => rfl
      omega

/-- **Nobody receives more than was reserved**, over any time. -/
theorem never_more_than_reserved {w w' : State} {ops : List (Nat × Op)} (hr : Run w ops w') {i : Nat}
    (hi : i < w.tree.reservationCount) :
    (ops.map fun p => p.2.claimed i).sum + (w'.tree.reservation i).left ≤ (w.tree.reservation i).left := by
  induction hr with
  | nil => simp
  | cons hn _ ih =>
    obtain ⟨_, t, hs, rfl⟩ := next_some hn
    have h1 := claimed_step hs hi
    have h2 := ih h1.1
    simp only [List.map_cons, List.sum_cons]
    simp only at h2
    omega

/-- **How free money leaves**: by a withdrawal, a payment or a reservation, and in no other way. The emergency withdrawal of the contract is a
withdrawal of everything that is free. -/
theorem free_falls_only_by {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') (hlt : t'.free < t.free) :
    (∃ a, op = .withdraw a) ∨ (∃ v m a, op = .pay v m a) ∨ (∃ v m a x one, op = .reserve v m a x one) := by
  cases op with
  | withdraw a => exact Or.inl ⟨a, rfl⟩
  | pay v m a => exact Or.inr (Or.inl ⟨v, m, a, rfl⟩)
  | reserve v m a x one => exact Or.inr (Or.inr ⟨v, m, a, x, one, rfl⟩)
  | deposit a => simp only [Tree.step] at h; cases h; simp at hlt; omega
  | addNode s p c f x cl => obtain ⟨_, g, _, ht⟩ := addNode_some h; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | setLimits s v c f x =>
    by_cases h0 : v = 0
    · subst h0; obtain ⟨_, _, _, ht⟩ := setLimits_root_some h; subst ht; exact absurd hlt (Nat.lt_irrefl _)
    · obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 h; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | setAuthority s v cl => obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | restrictPayees s v on => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | allowPayee s v m b => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | stopNode s v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | stopWithSecret v => obtain ⟨_, ht⟩ := step_stopWithSecret_some h; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | claim i q => obtain ⟨_, ht⟩ := step_claim_some h; subst ht; exact absurd hlt (Nat.lt_irrefl _)
  | release i b => obtain ⟨_, ht⟩ := step_release_some h; subst ht; simp only at hlt; omega

/-- Before it expires, a reservation is released only with the payee's agreement. -/
theorem no_early_release {t t' : Tree} {now i : Nat} {ok : Bool} (h : t.step now (.release i ok) = some t')
    (hearly : now < (t.reservation i).expiry) : ok = true := by
  obtain ⟨⟨_, _, h1⟩, _⟩ := step_release_some h
  rcases h1 with h1 | h1
  · exact h1
  · omega

/-! ### Unused reservations cost nothing -/

/-- Every counter follows from the spending: two trees of the same shape with the same spending agree. -/
theorem Consistent.unique {f g : Nat → Node} {n e : Nat} {own stoppedAt : Nat → Nat} (ho : Ordered f n)
    (hpar : ∀ c, (g c).parent = (f c).parent) (hfl : ∀ c, (g c).floor = (f c).floor)
    (hstop : ∀ c, (g c).stopped = (f c).stopped) (hf : Consistent f n e own stoppedAt 0 0 0) (hg : Consistent g n e own stoppedAt 0 0 0)
    {u : Nat} (hu : u < n) : use g e u = use f e u := by
  induction hk : n - u using Nat.strongRecOn generalizing u with
  | _ k ih =>
    have h1 := hf u hu
    have h2 := hg u hu
    simp at h1 h2
    rw [h1, h2]
    congr 1
    apply childSum_congr (fun c _ _ => hpar c)
    intro c hc hc0 hcp
    have hlt := ho c (by omega) hc
    have := ih (n - c) (by omega) hc rfl
    simp [childCost, stoppedBefore, hstop c, Node.cost, hfl c, this]

/-- **A reservation that is given back leaves no trace.** Make a reservation and release it unused in the same epoch, with nothing in
between, and every counter, the free money and what every node can spend are as before. If other requests came in between, the counters
still fit together (`refund_consistent`). -/
theorem refund_is_exact {w w1 w2 : State} (hw : Reachable w) {now now' v payee a expiry : Nat} {ok one : Bool}
    (h1 : w.next now (.reserve v payee a expiry one) = some w1)
    (h2 : w1.next now' (.release w.tree.reservationCount ok) = some w2)
    (he : w.tree.epochAt now' = w.tree.epochAt now) :
    (∀ u, u < w.tree.size → use w2.tree.node (w.tree.epochAt now) u = use w.tree.node (w.tree.epochAt now) u)
    ∧ w2.tree.free = w.tree.free
    ∧ ∀ u, u < w.tree.size →
        spendable (w2.tree.fundsAt (w.tree.epochAt now)) (w.tree.epochAt now) w2.tree.node u
          = spendable (w.tree.fundsAt (w.tree.epochAt now)) (w.tree.epochAt now) w.tree.node u := by
  have hw1 : Reachable w1 := hw.run (.cons h1 (.nil _))
  have hw2 : Reachable w2 := hw1.run (.cons h2 (.nil _))
  have e1 := (next_epoch h1).1
  have e2 := (next_epoch h2).1
  have ht0 := (next_some h1).1
  have hi := hw.inv (e := w.tree.epochAt now) (epochAt_mono ht0)
  obtain ⟨_, t1, hs1, hw1eq⟩ := next_some h1
  obtain ⟨_, t2, hs2, hw2eq⟩ := next_some h2
  obtain ⟨s1, hsp, ht1⟩ := step_reserve_some hs1
  obtain ⟨⟨hv, _, hfree, _, _⟩, f, hf, hs1eq⟩ := spend_some hsp
  have hper : t1.epochAt now' = w.tree.epochAt now := by
    rw [← he]; simp [Tree.epochAt, (step_settings hs1).1]
  have hep1 : w1.tree.epochAt now' = w.tree.epochAt now := by rw [hw1eq]; exact hper
  have hi2 := hw2.inv (e := w.tree.epochAt now) (by rw [e2, hep1]; exact Nat.le_refl _)
  have hres : w1.tree.reservation w.tree.reservationCount
      = { node := v, payee := payee, epoch := w.tree.epochAt now, left := a, expiry := expiry, oneTime := one } := by
    rw [hw1eq]; simp only [ht1]; exact upd_same _ _ _
  have cfg1 : ∀ u, (t1.node u).config = (w.tree.node u).config := fun u => by
    rw [ht1]; exact spend_config hsp u
  have hs2' : t1.step now' (.release w.tree.reservationCount ok) = some t2 := by rw [hw1eq] at hs2; exact hs2
  have cfg : ∀ u, (w2.tree.node u).config = (w.tree.node u).config := fun u => by
    rw [hw2eq]; exact (release_config hs2' u).trans (cfg1 u)
  have hown : ∀ c, w2.own c (w.tree.epochAt now) = w.own c (w.tree.epochAt now) := by
    intro c
    rw [hw2eq]
    show subAt w1.own (w1.tree.reservation w.tree.reservationCount).node (w1.tree.reservation w.tree.reservationCount).epoch
      (w1.tree.reservation w.tree.reservationCount).left c (w.tree.epochAt now) = _
    rw [hres, hw1eq]
    show subAt (addAt w.own v (w.tree.epochAt now) a) v (w.tree.epochAt now) a c (w.tree.epochAt now) = _
    by_cases hc : c = v <;> simp [subAt, addAt, hc]
  have hstoppedAt : w2.stoppedAt = w.stoppedAt := by rw [hw2eq, hw1eq]; rfl
  have hsize : w2.tree.size = w.tree.size := by
    have h3 : t2.size = t1.size := by obtain ⟨_, ht⟩ := step_release_some hs2'; rw [ht]
    have h4 : t1.size = w.tree.size := by rw [ht1]; exact (spend_rest hsp).1
    rw [hw2eq]; exact h3.trans h4
  have huse : ∀ u, u < w.tree.size →
      use w2.tree.node (w.tree.epochAt now) u = use w.tree.node (w.tree.epochAt now) u := by
    intro u hu
    have b2 := hi2.spent.consistent
    rw [hsize, hstoppedAt] at b2
    have b2' : Consistent w2.tree.node w.tree.size (w.tree.epochAt now) (fun c => w.own c (w.tree.epochAt now))
        w.stoppedAt 0 0 0 := by
      intro c hc; have := b2 c hc; simp only [hown] at this; exact this
    exact Consistent.unique hi.shape.order (fun c => config_parent (cfg c)) (fun c => config_floor (cfg c))
      (fun c => config_stopped (cfg c)) hi.spent.consistent b2' hu
  have hc2 : w2.tree.free = w.tree.free := by
    obtain ⟨_, ht⟩ := step_release_some hs2'
    have h3 : t1.reservation w.tree.reservationCount = { node := v, payee := payee, epoch := w.tree.epochAt now, left := a, expiry := expiry, oneTime := one } := by
      rw [ht1]; exact upd_same _ _ _
    have h4 : t1.free = w.tree.free - a := by rw [ht1, hs1eq]
    rw [hw2eq]
    show t2.free = _
    rw [ht]; simp only [h3, h4]; omega
  have hp2 : w2.tree.fundsAt (w.tree.epochAt now) = w.tree.fundsAt (w.tree.epochAt now) := by
    have p1 := hi2.money.funds
    have p2 := hi.money.funds
    rw [hsize] at p1
    rw [p1, p2, hc2]
    congr 1
    rw [total_congr (f := w.tree.node) (g := w2.tree.node) (fun c _ => config_parent (cfg c)) (fun c _ => hown c)]
  refine ⟨huse, hc2, fun u hu => ?_⟩
  rw [hp2]
  apply Nat.le_antisymm
  · exact spendable_mono fun c hc => ⟨(config_parent (cfg c)).symm, (config_cap (cfg c)).symm,
      (config_floor (cfg c)).symm, Nat.le_of_eq (huse c (by omega)).symm⟩
  · exact spendable_mono fun c hc => ⟨config_parent (cfg c), config_cap (cfg c),
      config_floor (cfg c), Nat.le_of_eq (huse c (by omega))⟩

end Leash
