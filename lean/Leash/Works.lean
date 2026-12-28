import Leash.Money

/-!
# What can always be done, and what it does

Most other files say what cannot happen. This one says what has to be possible: that the owner gets the money out, that a reservation can
be given back, and when exactly a node can be added and limits can be changed. At the end, that a request does what it says.
-/

namespace Leash

/-! ## Money -/

theorem next_eq {w : State} {now : Nat} {op : Op} {t : Tree} (ht : w.time ≤ now) (h : w.tree.step now op = some t) :
    ∃ w', w.next now op = some w' ∧ w'.tree = t ∧ w'.balance = w.balanceAfter op := by
  exact ⟨{ tree := t, own := w.ownAfter (w.tree.epochAt now) op, peak := w.peakAfter (w.tree.epochAt now) t,
           stoppedAt := w.stoppedAfter (w.tree.epochAt now) op, balance := w.balanceAfter op, time := now },
    by simp [State.next, ht, h], rfl, rfl⟩

theorem next_iff {w : State} {now : Nat} {op : Op} (ht : w.time ≤ now) :
    (∃ w', w.next now op = some w') ↔ ∃ t, w.tree.step now op = some t := by
  constructor
  · rintro ⟨w', h⟩; obtain ⟨_, t, hs, _⟩ := next_some h; exact ⟨t, hs⟩
  · rintro ⟨t, h⟩; obtain ⟨w', h', _⟩ := next_eq ht h; exact ⟨w', h'⟩

/-- **The owner can always take out all free money**, whatever was stopped or has expired. -/
theorem owner_can_always_withdraw {w : State} {now a : Nat} (ht : w.time ≤ now) (ha : a ≤ w.tree.free) :
    ∃ w', w.next now (.withdraw a) = some w' ∧ w'.tree.free = w.tree.free - a ∧ w'.balance = w.balance - a := by
  obtain ⟨w', h, h1, h2⟩ := next_eq (op := .withdraw a) ht (by simp only [Tree.step]; rw [ite_eq_left ha])
  exact ⟨w', h, by rw [h1], h2⟩

/-- **A payee can always give a reservation back, and once it has expired anybody can release it.** All that is left of it is free
again, also if the node was stopped or the limits changed. -/
theorem release_always_works {w : State} {now i : Nat} {agreed : Bool} (ht : w.time ≤ now) (hi : i < w.tree.reservationCount)
    (hl : 0 < (w.tree.reservation i).left) (h : agreed = true ∨ (w.tree.reservation i).expiry ≤ now) :
    ∃ w', w.next now (.release i agreed) = some w' ∧ w'.tree.free = w.tree.free + (w.tree.reservation i).left
      ∧ (w'.tree.reservation i).left = 0 ∧ w'.balance = w.balance := by
  obtain ⟨w', h', h1, h2⟩ := next_eq (op := .release i agreed) ht (by simp only [Tree.step]; rw [ite_eq_left ⟨hi, hl, h⟩])
  exact ⟨w', h', by rw [h1], by rw [h1]; simp, h2⟩

/-! ## Nodes and limits -/

/-- What a new floor costs the node above at once, in this epoch. -/
def floorCost (used old new : Nat) : Nat := max new used - max old used

/-- **When exactly the limits of a node below the owner can be changed.** Besides the obvious conditions, the node above has to be able to
spend what a higher floor costs it in this epoch. -/
theorem setLimits_iff {w : State} (hw : Reachable w) {now s v cap floor expiry : Nat} (ht : w.time ≤ now) (h0 : v ≠ 0) :
    (∃ w', w.next now (.setLimits s v cap floor expiry) = some w') ↔
      v < w.tree.size ∧ w.tree.mayChange s v = true ∧ w.tree.mayAct now s = true ∧ w.tree.notStopped v = true
        ∧ (w.tree.node v).childFloors ≤ floor ∧ floor ≤ cap
        ∧ (w.tree.node (w.tree.node v).parent).childFloors - (w.tree.node v).floor + floor ≤ (w.tree.node (w.tree.node v).parent).floor
        ∧ floorCost (use w.tree.node (w.tree.epochAt now) v) (w.tree.node v).floor floor
          ≤ spendable (w.tree.fundsAt (w.tree.epochAt now)) (w.tree.epochAt now) w.tree.node (w.tree.node v).parent := by
  rw [next_iff ht]
  have ho := (hw.inv (Nat.le_refl _)).shape.order
  simp only [Tree.step]
  by_cases hc : v < w.tree.size ∧ w.tree.mayChange s v = true ∧ w.tree.mayAct now s = true ∧ w.tree.notStopped v = true
      ∧ (w.tree.node v).childFloors ≤ floor ∧ floor ≤ cap
  · rw [ite_eq_left hc, ite_eq_right h0]
    have hp : (w.tree.node v).parent < v := ho v (by omega) hc.1
    by_cases h1 : (w.tree.node (w.tree.node v).parent).childFloors - (w.tree.node v).floor + floor
        ≤ (w.tree.node (w.tree.node v).parent).floor
    · rw [ite_eq_left h1]
      have ho' : Ordered (upd w.tree.node v { w.tree.node v with cap := cap, floor := floor, expiry := expiry }) w.tree.size :=
        ho.congr (by intro c; by_cases hcv : c = v
                     · subst hcv; rw [upd_same]
                     · rw [upd_other _ _ hcv])
      have hch := charge_iff (limit := w.tree.fundsAt (w.tree.epochAt now)) (e := w.tree.epochAt now)
        (a := max floor (use w.tree.node (w.tree.epochAt now) v) - max (w.tree.node v).floor (use w.tree.node (w.tree.epochAt now) v))
        ho' (Nat.lt_trans hp hc.1)
      rw [spendable_congr (f := w.tree.node) (fun c hc' => upd_other _ _ (by omega))] at hch
      constructor
      · rintro ⟨t, h⟩
        refine ⟨hc.1, hc.2.1, hc.2.2.1, hc.2.2.2.1, hc.2.2.2.2.1, hc.2.2.2.2.2, h1, hch.1 ?_⟩
        split at h
        · rename_i g hg; exact ⟨g, hg⟩
        · cases h
      · rintro ⟨_, _, _, _, _, _, _, h⟩
        obtain ⟨g, hg⟩ := hch.2 h
        unfold use at hg
        rw [hg]
        exact ⟨_, rfl⟩
    · rw [ite_eq_right h1]
      constructor
      · rintro ⟨t, h⟩; cases h
      · rintro ⟨_, _, _, _, _, _, h, _⟩; exact absurd h h1
  · rw [ite_eq_right hc]
    constructor
    · rintro ⟨t, h⟩; cases h
    · rintro ⟨a, b, c, d, e, f, _⟩; exact absurd ⟨a, b, c, d, e, f⟩ hc

/-- **As long as neither the node nor one above it is stopped, its cap and expiry can always be changed, and its floor can always be
lowered**, as far as the floors of the children allow it. No budget and no money is needed for that. But a node can hand its floor on to new children, and then its own floor cannot go below that
(`Examples.lean`). Stopping it always works. -/
theorem limits_can_always_be_lowered {w : State} (hw : Reachable w) {now s v cap floor expiry : Nat} (ht : w.time ≤ now) (h0 : v ≠ 0)
    (hv : v < w.tree.size) (hs : w.tree.mayChange s v = true) (ha : w.tree.mayAct now s = true) (hn : w.tree.notStopped v = true)
    (hlow : floor ≤ (w.tree.node v).floor) (hchild : (w.tree.node v).childFloors ≤ floor) (hcap : floor ≤ cap) :
    ∃ w', w.next now (.setLimits s v cap floor expiry) = some w' := by
  have hi := (hw.inv (Nat.le_refl _)).shape
  have hp := hi.order v (by omega) hv
  have h1 := hi.floor_counted hv h0 (notStopped_above hi.order hv hn (under_refl v))
  have h2 := hi.childFloorsLe _ (Nat.lt_trans hp hv)
  exact (setLimits_iff hw ht h0).2 ⟨hv, hs, ha, hn, hchild, hcap, by omega, by unfold floorCost; omega⟩

/-- **When exactly a node can be added.** Its floor counts at once, so the node above has to be able to spend that much now. -/
theorem addNode_iff {w : State} (hw : Reachable w) {now s p cap floor expiry : Nat} {classical : Bool} (ht : w.time ≤ now) :
    (∃ w', w.next now (.addNode s p cap floor expiry classical) = some w') ↔
      p < w.tree.size ∧ under w.tree.node s p = true ∧ w.tree.active now p = true ∧ floor ≤ cap
        ∧ (w.tree.node p).childFloors + floor ≤ (w.tree.node p).floor ∧ (w.tree.node p).depth < w.tree.maxDepth
        ∧ (classical = true → w.tree.pqOnly = false)
        ∧ floor ≤ spendable (w.tree.fundsAt (w.tree.epochAt now)) (w.tree.epochAt now) w.tree.node p := by
  rw [next_iff ht]
  have hi := (hw.inv (Nat.le_refl _)).shape
  have hact : p < w.tree.size → under w.tree.node s p = true → w.tree.active now p = true → w.tree.mayAct now s = true := by
    intro h1 h2 h3
    have hs := Nat.lt_of_le_of_lt (under_le h2) h1
    simp only [Tree.mayAct, Bool.or_eq_true]
    refine Or.inr ((pathAll_iff hi.order hs).2 fun u hu => ?_)
    exact (pathAll_iff hi.order h1).1 h3 u (under_trans hu h2)
  simp only [Tree.step]
  by_cases hc : p < w.tree.size ∧ under w.tree.node s p = true ∧ w.tree.mayAct now s = true ∧ w.tree.active now p = true
      ∧ floor ≤ cap ∧ (w.tree.node p).childFloors + floor ≤ (w.tree.node p).floor
      ∧ (w.tree.node p).depth < w.tree.maxDepth ∧ (classical = true → w.tree.pqOnly = false)
  · rw [ite_eq_left hc]
    have hch := charge_iff (limit := w.tree.fundsAt (w.tree.epochAt now)) (e := w.tree.epochAt now) (a := floor)
      (f := upd w.tree.node w.tree.size (w.tree.newNode (w.tree.epochAt now) p cap floor expiry classical)) (n := w.tree.size) (v := p)
      (by intro c h1 h2; rw [upd_other _ _ (by omega)]; exact hi.order c h1 h2) hc.1
    rw [spendable_congr (f := w.tree.node) (fun c hc' => upd_other _ _ (by omega))] at hch
    constructor
    · rintro ⟨t, h⟩
      refine ⟨hc.1, hc.2.1, hc.2.2.2.1, hc.2.2.2.2.1, hc.2.2.2.2.2.1, hc.2.2.2.2.2.2.1, hc.2.2.2.2.2.2.2, hch.1 ?_⟩
      split at h
      · rename_i g hg; exact ⟨g, hg⟩
      · cases h
    · rintro ⟨_, _, _, _, _, _, _, h⟩
      obtain ⟨g, hg⟩ := hch.2 h
      rw [hg]
      exact ⟨_, rfl⟩
  · rw [ite_eq_right hc]
    constructor
    · rintro ⟨t, h⟩; cases h
    · rintro ⟨a, b, c, d, e, f, g, _⟩; exact absurd ⟨a, b, hact a b c, c, d, e, f, g⟩ hc

/-! ## A request does what it says -/

theorem addNode_does {t t' : Tree} {now s p cap floor expiry : Nat} {cl : Bool}
    (h : t.step now (.addNode s p cap floor expiry cl) = some t') :
    t'.size = t.size + 1 ∧ (t'.node t.size).parent = p ∧ (t'.node t.size).cap = cap ∧ (t'.node t.size).floor = floor
      ∧ (t'.node t.size).expiry = expiry ∧ (t'.node t.size).classical = cl ∧ (t'.node t.size).stopped = false
      ∧ (t'.node t.size).restricted = false ∧ ∀ m, t'.allowed t.size m = false := by
  have h1 := addNode_new h
  obtain ⟨_, g, _, ht⟩ := addNode_some h
  rw [h1]
  refine ⟨by subst ht; rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, fun m => ?_⟩
  subst ht; simp

theorem setLimits_does {t t' : Tree} {now s v cap floor expiry : Nat} (h : t.step now (.setLimits s v cap floor expiry) = some t') :
    (t'.node v).cap = cap ∧ (t'.node v).floor = floor ∧ (t'.node v).expiry = expiry := by
  by_cases h0 : v = 0
  · subst h0
    obtain ⟨_, _, hf, ht⟩ := setLimits_root_some h
    subst ht; simp [hf]
  · obtain ⟨_, g, r, hg, hr, ht⟩ := setLimits_some h0 h
    subst ht
    have h1 := replaceChildFloor_cap (t.epochAt now) r (t.node v).parent (t.node v).floor floor v
    have h2 := replaceChildFloor_floor (t.epochAt now) r (t.node v).parent (t.node v).floor floor v
    have h3 := (replaceChildFloor_rest (t.epochAt now) r (t.node v).parent (t.node v).floor floor v).1
    have c1 := (charge_walked hg).config v
    have c2 : (r v).config = (g v).config := by rw [← hr]; exact (refund_walked _ _ _ _).config v
    have c3 := c2.trans c1
    rw [upd_same] at c3
    exact ⟨h1.trans (config_cap c3), h2.trans (config_floor c3), h3.trans (config_expiry c3)⟩

theorem setAuthority_does {t t' : Tree} {now s v : Nat} {cl : Bool} (h : t.step now (.setAuthority s v cl) = some t') :
    (t'.node v).classical = cl := by
  obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
  subst ht; simp

theorem restrictPayees_does {t t' : Tree} {now s v : Nat} {on : Bool} (h : t.step now (.restrictPayees s v on) = some t') :
    (t'.node v).restricted = on := by
  obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
  subst ht; simp

theorem allowPayee_does {t t' : Tree} {now s v m : Nat} {ok : Bool} (h : t.step now (.allowPayee s v m ok) = some t') :
    t'.allowed v m = ok := by
  obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl
  subst ht; simp

theorem reserve_does {t t' : Tree} {now v payee a expiry : Nat} {one : Bool}
    (h : t.step now (.reserve v payee a expiry one) = some t') :
    t'.reservationCount = t.reservationCount + 1 ∧ t'.reservation t.reservationCount
      = { node := v, payee := payee, epoch := t.epochAt now, left := a, expiry := expiry, oneTime := one } := by
  obtain ⟨t1, _, ht⟩ := step_reserve_some h
  subst ht; exact ⟨rfl, upd_same _ _ _⟩

end Leash
