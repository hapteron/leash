import Leash.Safety

/-! # Payments, reservations and refunds keep every fact -/

namespace Leash

theorem not_stopped_not_before {f : Nat → Node} {stoppedAt : Nat → Nat} {e v : Nat}
    (h : ∀ u, under f u v = true → (f u).stopped = false) :
    ∀ u, under f u v = true → stoppedBefore f stoppedAt e u = false := fun u hu => not_stoppedBefore_of_not_stopped (h u hu)

/-- What a successful charge does to the ledger facts. -/
theorem Inv.spend {w : State} {e v a : Nat} {f : Nat → Node} (h : Inv w e) (hv : v < w.tree.size)
    (hstop : ∀ u, under w.tree.node u v = true → (w.tree.node u).stopped = false)
    (hf : charge (w.tree.fundsAt e) e w.tree.node v a = some f) :
    Shape f w.tree.size e w.stoppedAt ∧ Spent f w.tree.size e (addAt w.own v e a) w.stoppedAt ∧
    (∀ u, use f e u ≤ use w.tree.node e u ∨ use f e u ≤ (f u).cap) ∧
    (∀ u x, x ≠ e → total f w.tree.size (fun c => addAt w.own v e a c x) u
      = total w.tree.node w.tree.size (fun c => w.own c x) u) ∧
    total f w.tree.size (fun c => addAt w.own v e a c e) 0
      = total w.tree.node w.tree.size (fun c => w.own c e) 0 + a := by
  have hw := charge_walked hf
  refine ⟨hw.shape hv h.shape, ⟨?_, ?_, ?_, ?_⟩, ?_, ?_, ?_⟩
  · refine charge_consistent h.shape.order hv (not_stopped_not_before hstop) ?_ hf
    intro u hu
    have := h.spent.consistent u hu
    by_cases huv : u = v
    · subst huv; simp [addAt] at this ⊢; omega
    · simp [addAt, huv] at this ⊢; exact this
  · intro c d x hd hu hc hx
    rw [hw.under] at hu
    rw [config_stopped (hw.config c)] at hc
    by_cases hdx : d = v ∧ x = e
    · obtain ⟨h1, _⟩ := hdx
      subst h1
      rw [hstop c hu] at hc; cases hc
    · simp only [addAt, hdx, ite_false]
      exact h.spent.belowStopped c d x hd hu hc hx
  · intro d x hx
    have : ¬ (d = v ∧ x = e) := fun hh => by omega
    simp only [addAt, this, ite_false]
    exact h.spent.noFuture d x hx
  · intro d x hd
    have : ¬ (d = v ∧ x = e) := fun hh => by omega
    simp only [addAt, this, ite_false]
    exact h.spent.noUnknown d x hd
  · intro u
    have := (charge_bounds hf u).2.1
    rw [config_cap (hw.config u)]
    rcases this with h1 | h1
    · left; omega
    · right; exact h1
  · intro u x hx
    apply total_congr (fun c _ => config_parent (hw.config c))
    intro c _
    simp [addAt, hx]
  · rw [total_congr (f := w.tree.node) (g := f) (own := fun c => addAt w.own v e a c e)
      (fun c _ => config_parent (hw.config c)) (fun _ _ => rfl)]
    rw [total_add (own := fun c => w.own c e) (a := a) hv (by simp [addAt])
      (by intro c _ hcv; simp [addAt, hcv])]
    simp [root_above h.shape.order hv]

theorem Inv.pay {w : State} {e now v a : Nat} {f : Nat → Node} (h : Inv w e) (hv : v < w.tree.size)
    (ha : a ≤ w.tree.free)
    (hstop : ∀ u, under w.tree.node u v = true → (w.tree.node u).stopped = false)
    (hf : charge (w.tree.fundsAt e) e w.tree.node v a = some f) :
    let t : Tree := { w.tree with node := f, free := w.tree.free - a, funds := w.tree.fundsAt e,
                                  fundsEpoch := e }
    Inv { tree := t, own := addAt w.own v e a, peak := w.peakAfter e t, stoppedAt := w.stoppedAt,
          balance := w.balance - a, time := now } e := by
  intro t
  obtain ⟨hs, hsp, hu, hpast, htot⟩ := h.spend hv hstop hf
  refine h.build (t := t) hs hsp ?_ (Nat.le_refl _) (fun u _ => hu u) ?_
  · have h1 := h.money.funds
    have h2 := h.money.balance
    exact
      { funds := by
          show t.fundsAt e = w.tree.free - a
            + total f w.tree.size (fun c => addAt w.own v e a c e) 0
          rw [htot]
          have : t.fundsAt e = w.tree.fundsAt e := by simp [t, Tree.fundsAt]
          omega
        fundsFresh := Nat.le_refl _
        reservationNode := h.money.reservationNode
        reservedLe := fun d x => by
          refine Nat.le_trans (h.money.reservedLe d x) ?_
          simp only [addAt]; split <;> omega
        balance := by
          show w.balance - a = w.tree.free - a + sum w.tree.reservationCount (fun i => (w.tree.reservation i).left)
          omega }
  · intro u x hun hx
    show total f w.tree.size (fun c => addAt w.own v e a c x) u ≤ _
    rw [hpast u x hx]; exact h.past u x hun

theorem Inv.reserve {w : State} {e now v payee a expiry : Nat} {one : Bool} {f : Nat → Node} (h : Inv w e)
    (hv : v < w.tree.size) (ha : a ≤ w.tree.free)
    (hstop : ∀ u, under w.tree.node u v = true → (w.tree.node u).stopped = false)
    (hf : charge (w.tree.fundsAt e) e w.tree.node v a = some f) :
    let t : Tree := { w.tree with
      node := f, free := w.tree.free - a, funds := w.tree.fundsAt e, fundsEpoch := e
      reservationCount := w.tree.reservationCount + 1
      reservation := upd w.tree.reservation w.tree.reservationCount
        { node := v, payee := payee, epoch := e, left := a, expiry := expiry, oneTime := one } }
    Inv { tree := t, own := addAt w.own v e a, peak := w.peakAfter e t, stoppedAt := w.stoppedAt,
          balance := w.balance, time := now } e := by
  intro t
  obtain ⟨hs, hsp, hu, hpast, htot⟩ := h.spend hv hstop hf
  have hold : ∀ i, i < w.tree.reservationCount → t.reservation i = w.tree.reservation i := fun i hi =>
    upd_other _ _ (by omega)
  have hnew : t.reservation w.tree.reservationCount
      = { node := v, payee := payee, epoch := e, left := a, expiry := expiry, oneTime := one } := upd_same _ _ _
  refine h.build (t := t) hs hsp ?_ (Nat.le_refl _) (fun u _ => hu u) ?_
  · have h1 := h.money.funds
    have h2 := h.money.balance
    exact
      { funds := by
          show t.fundsAt e = w.tree.free - a
            + total f w.tree.size (fun c => addAt w.own v e a c e) 0
          rw [htot]
          have : t.fundsAt e = w.tree.fundsAt e := by simp [t, Tree.fundsAt]
          omega
        fundsFresh := Nat.le_refl _
        reservationNode := fun i hi => by
          have hi' : i < w.tree.reservationCount + 1 := hi
          by_cases h0 : i = w.tree.reservationCount
          · subst h0; rw [hnew]; exact ⟨hv, Nat.le_refl _⟩
          · rw [hold i (by omega)]; exact h.money.reservationNode i (by omega)
        reservedLe := fun d x => by
          show sum (w.tree.reservationCount + 1) (fun i => if (t.reservation i).node = d ∧ (t.reservation i).epoch = x
            then (t.reservation i).left else 0) ≤ addAt w.own v e a d x
          rw [sum_succ, sum_congr (g := fun i => if (w.tree.reservation i).node = d ∧ (w.tree.reservation i).epoch = x
            then (w.tree.reservation i).left else 0) (fun i hi => by rw [hold i hi]), hnew]
          have := h.money.reservedLe d x
          by_cases hdx : d = v ∧ x = e
          · obtain ⟨h3, h4⟩ := hdx
            subst h3; subst h4
            simp only [addAt, and_self, ite_true]; omega
          · have hdx' : ¬ (v = d ∧ e = x) := fun hh => hdx ⟨hh.1.symm, hh.2.symm⟩
            simp only [addAt, hdx, hdx', ite_false]; omega
        balance := by
          show w.balance = w.tree.free - a + sum (w.tree.reservationCount + 1) (fun i => (t.reservation i).left)
          rw [sum_succ, sum_congr (g := fun i => (w.tree.reservation i).left) (fun i hi => by rw [hold i hi]),
            hnew]
          show w.balance = w.tree.free - a + (sum w.tree.reservationCount (fun i => (w.tree.reservation i).left) + a)
          omega }
  · intro u x hun hx
    show total f w.tree.size (fun c => addAt w.own v e a c x) u ≤ _
    rw [hpast u x hx]; exact h.past u x hun

theorem Inv.claim {w : State} {e now i q : Nat} (h : Inv w e) (hi : i < w.tree.reservationCount)
    (hq : q ≤ (w.tree.reservation i).left) :
    let t : Tree := { w.tree with
      reservation := upd w.tree.reservation i { w.tree.reservation i with left := (w.tree.reservation i).left - q } }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance - q,
          time := now } e := by
  intro t
  have hsame : t.reservation i = { w.tree.reservation i with left := (w.tree.reservation i).left - q } := upd_same _ _ _
  have hother : ∀ j, j ≠ i → t.reservation j = w.tree.reservation j := fun j hj => upd_other _ _ hj
  refine h.build (t := t) h.shape h.spent ?_ (Nat.le_refl _) (fun u _ => Or.inl (Nat.le_refl _))
    (fun u x hu _ => h.past u x hu)
  have h2 := h.money.balance
  exact
    { funds := h.money.funds
      fundsFresh := h.money.fundsFresh
      reservationNode := fun j hj => by
        by_cases hji : j = i
        · subst hji; rw [hsame]; exact h.money.reservationNode j hj
        · rw [hother j hji]; exact h.money.reservationNode j hj
      reservedLe := fun d x => by
        refine Nat.le_trans (sum_le ?_) (h.money.reservedLe d x)
        intro j _
        by_cases hji : j = i
        · subst hji; rw [hsame]
          show (if (w.tree.reservation j).node = d ∧ (w.tree.reservation j).epoch = x then (w.tree.reservation j).left - q else 0) ≤ _
          split <;> omega
        · rw [hother j hji]; exact Nat.le_refl _
      balance := by
        have := sum_change (f := fun j => (t.reservation j).left) (g := fun j => (w.tree.reservation j).left) hi
          (fun j _ hji => by simp only [hother j hji])
        have h3 : (t.reservation i).left = (w.tree.reservation i).left - q := by rw [hsame]
        show w.balance - q = w.tree.free + sum w.tree.reservationCount (fun j => (t.reservation j).left)
        simp only [h3] at this
        omega }

theorem subAt_le (g : Nat → Nat → Nat) (v e a u x : Nat) : subAt g v e a u x ≤ g u x := by
  simp only [subAt]; split <;> omega

theorem Inv.release {w : State} {e now i : Nat} (h : Inv w e) (hi : i < w.tree.reservationCount)
    (hpos : 0 < (w.tree.reservation i).left) :
    let b := w.tree.reservation i
    let t : Tree := { w.tree with
      node := if b.epoch = e then refund e w.tree.node b.node b.left else w.tree.node
      free := w.tree.free + b.left
      funds := w.tree.fundsAt e + (if b.epoch = e then 0 else b.left)
      fundsEpoch := e
      reservation := upd w.tree.reservation i { b with left := 0 } }
    Inv { tree := t, own := subAt w.own b.node b.epoch b.left, peak := w.peakAfter e t,
          stoppedAt := w.stoppedAt, balance := w.balance, time := now } e := by
  intro b t
  have hpos' : 0 < b.left := hpos
  have hbn : b.node < w.tree.size := (h.money.reservationNode i hi).1
  have hreserved : b.left ≤ w.own b.node b.epoch := by
    refine Nat.le_trans ?_ (h.money.reservedLe b.node b.epoch)
    have := le_sum (fun j => if (w.tree.reservation j).node = b.node ∧ (w.tree.reservation j).epoch = b.epoch
      then (w.tree.reservation j).left else 0) hi
    simpa [b] using this
  have hsame : t.reservation i = { b with left := 0 } := upd_same _ _ _
  have hother : ∀ j, j ≠ i → t.reservation j = w.tree.reservation j := fun j hj => upd_other _ _ hj
  -- the tree after the refund, whichever case applies
  have hwalk : Walked e w.tree.node t.node b.node := by
    show Walked e w.tree.node (if b.epoch = e then refund e w.tree.node b.node b.left else w.tree.node) b.node
    split
    · exact refund_walked _ _ _ _
    · exact Walked.refl _ _ _
  have hconsistent : Consistent t.node w.tree.size e (fun c => subAt w.own b.node b.epoch b.left c e) w.stoppedAt 0 0 0 := by
    show Consistent (if b.epoch = e then refund e w.tree.node b.node b.left else w.tree.node) _ _ _ _ _ _ _
    split
    · rename_i hbe
      apply refund_consistent h.shape.order hbn
      · intro u hu
        cases hg : stoppedBefore w.tree.node w.stoppedAt e u with
        | false => rfl
        | true =>
          simp only [stoppedBefore, Bool.and_eq_true, decide_eq_true_eq] at hg
          have := h.spent.belowStopped u b.node e hbn hu hg.1 hg.2
          rw [hbe] at hreserved; omega
      · intro u hu
        have := h.spent.consistent u hu
        by_cases hub : u = b.node
        · rw [hbe] at hreserved
          subst hub; simp [subAt, hbe] at this ⊢; omega
        · simp [subAt, hub] at this ⊢; exact this
    · rename_i hbe
      intro u hu
      have := h.spent.consistent u hu
      have hne : ¬ (u = b.node ∧ e = b.epoch) := fun hh => hbe hh.2.symm
      simp only [subAt, hne, ite_false] at this ⊢; exact this
  have huse : ∀ u, use t.node e u ≤ use w.tree.node e u := by
    intro u
    show use (if b.epoch = e then refund e w.tree.node b.node b.left else w.tree.node) e u ≤ _
    split
    · exact refund_le _ _ _ _ _
    · exact Nat.le_refl _
  have htotle : ∀ u x, total t.node w.tree.size (fun c => subAt w.own b.node b.epoch b.left c x) u
      ≤ total w.tree.node w.tree.size (fun c => w.own c x) u := by
    intro u x
    rw [total_congr (f := w.tree.node) (fun c _ => config_parent (hwalk.config c)) (fun _ _ => rfl)]
    exact total_mono fun c _ => subAt_le _ _ _ _ _ _
  refine h.build (t := t) (hwalk.shape hbn h.shape) ⟨hconsistent, ?_, ?_, ?_⟩ ?_ (Nat.le_refl _)
    (fun u _ => Or.inl (huse u)) (fun u x hun _ => Nat.le_trans (htotle u x) (h.past u x hun))
  · intro c d x hd hu hc hx
    have := hwalk.belowStopped h.spent.belowStopped c d x hd hu hc hx
    have h1 := subAt_le w.own b.node b.epoch b.left d x
    omega
  · intro d x hx
    have := h.spent.noFuture d x hx
    have h1 := subAt_le w.own b.node b.epoch b.left d x
    omega
  · intro d x hd
    have := h.spent.noUnknown d x hd
    have h1 := subAt_le w.own b.node b.epoch b.left d x
    omega
  · have h1 := h.money.funds
    have h2 := h.money.balance
    exact
      { funds := by
          show t.fundsAt e = w.tree.free + b.left
            + total t.node w.tree.size (fun c => subAt w.own b.node b.epoch b.left c e) 0
          have h3 : t.fundsAt e = w.tree.fundsAt e + (if b.epoch = e then 0 else b.left) := by
            simp [t, Tree.fundsAt]
          rw [h3, total_congr (f := w.tree.node) (fun c _ => config_parent (hwalk.config c)) (fun _ _ => rfl)]
          by_cases hbe : b.epoch = e
          · rw [hbe] at hreserved
            have h4 := total_add (f := w.tree.node) (u := 0) (a := b.left)
              (own := fun c => subAt w.own b.node b.epoch b.left c e) (own' := fun c => w.own c e) hbn
              (by simp [subAt, hbe]; omega) (by intro c _ hcv; simp [subAt, hcv])
            simp [root_above h.shape.order hbn] at h4
            simp only [hbe, ite_true] at h4 ⊢
            omega
          · have h4 : total w.tree.node w.tree.size (fun c => subAt w.own b.node b.epoch b.left c e) 0
                = total w.tree.node w.tree.size (fun c => w.own c e) 0 := by
              apply total_congr (fun _ _ => rfl)
              intro c _
              have : ¬ (c = b.node ∧ e = b.epoch) := fun hh => hbe hh.2.symm
              simp [subAt, this]
            rw [h4]; simp only [hbe, ite_false]; omega
        fundsFresh := Nat.le_refl _
        reservationNode := fun j hj => by
          by_cases hji : j = i
          · subst hji; rw [hsame]; exact h.money.reservationNode j hj
          · rw [hother j hji]; exact h.money.reservationNode j hj
        reservedLe := fun d x => by
          have hold := h.money.reservedLe d x
          have hch := sum_change (f := fun j => if (t.reservation j).node = d ∧ (t.reservation j).epoch = x then (t.reservation j).left else 0)
            (g := fun j => if (w.tree.reservation j).node = d ∧ (w.tree.reservation j).epoch = x then (w.tree.reservation j).left else 0) hi
            (fun j _ hji => by simp only [hother j hji])
          have h5 : (if (t.reservation i).node = d ∧ (t.reservation i).epoch = x then (t.reservation i).left else 0) = 0 := by
            rw [hsame]; simp
          show sum w.tree.reservationCount (fun j => if (t.reservation j).node = d ∧ (t.reservation j).epoch = x then (t.reservation j).left else 0)
            ≤ subAt w.own b.node b.epoch b.left d x
          simp only [h5] at hch
          by_cases hdx : d = b.node ∧ x = b.epoch
          · obtain ⟨h6, h7⟩ := hdx
            subst h6; subst h7
            simp only [subAt, and_self, ite_true]
            simp only [b, and_self, ite_true] at hch hold ⊢
            omega
          · simp only [subAt, hdx, ite_false]; omega
        balance := by
          have hch := sum_change (f := fun j => (t.reservation j).left) (g := fun j => (w.tree.reservation j).left) hi
            (fun j _ hji => by simp only [hother j hji])
          have h5 : (t.reservation i).left = 0 := by rw [hsame]
          show w.balance = w.tree.free + b.left + sum w.tree.reservationCount (fun j => (t.reservation j).left)
          simp only [h5] at hch
          have h6 : (w.tree.reservation i).left = b.left := rfl
          omega }

end Leash
