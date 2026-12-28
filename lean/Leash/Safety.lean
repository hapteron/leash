import Leash.Edits

/-!
# Every request keeps every fact

One lemma per request, then `Inv.next` and `Reachable.inv`: whatever anyone submits, in whatever
order, the invariants hold.
-/

namespace Leash

/-! ### Reading a request's conditions -/

theorem active_notStopped {t : Tree} {now v u : Nat} (ho : Ordered t.node t.size) (hv : v < t.size)
    (h : t.active now v = true) (hu : under t.node u v = true) : (t.node u).stopped = false := by
  have := (pathAll_iff ho hv).1 h u hu
  simp at this; exact this.1

theorem notStopped_above {t : Tree} {v u : Nat} (ho : Ordered t.node t.size) (hv : v < t.size)
    (h : t.notStopped v = true) (hu : under t.node u v = true) : (t.node u).stopped = false := by
  have := (pathAll_iff ho hv).1 h u hu
  simpa using this

theorem spend_some {t t' : Tree} {now v payee a : Nat} (h : t.spend now v payee a = some t') :
    (v < t.size ∧ 0 < a ∧ a ≤ t.free ∧ t.active now v = true ∧ t.payeeAllowed v payee = true) ∧
    ∃ f, charge (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v a = some f ∧
      t' = { t with node := f, free := t.free - a, funds := t.fundsAt (t.epochAt now),
                    fundsEpoch := t.epochAt now } := by
  unfold Tree.spend at h
  simp only at h
  split at h
  · rename_i hc
    refine ⟨hc, ?_⟩
    split at h
    · rename_i f hf; cases h; exact ⟨f, hf, rfl⟩
    · cases h
  · cases h

theorem fundsAt_now (t : Tree) (f : Nat → Node) (c p e : Nat) :
    ({ t with node := f, free := c, funds := p, fundsEpoch := e } : Tree).fundsAt e = p := by
  simp [Tree.fundsAt]

/-! ### Assembling the new state -/

/-- What remains to be checked about counters once shape, spending and money are known. -/
theorem Inv.build {w : State} {e now balance' : Nat} {t : Tree} {own' : Nat → Nat → Nat}
    {stoppedAt' : Nat → Nat} (h : Inv w e) (hs : Shape t.node t.size e stoppedAt')
    (hsp : Spent t.node t.size e own' stoppedAt') (hm : Money t e own' balance')
    (hsize : w.tree.size ≤ t.size)
    (huse : ∀ u, u < t.size → use t.node e u ≤ use w.tree.node e u ∨ use t.node e u ≤ (t.node u).cap)
    (hpast : ∀ u x, u < t.size → x ≠ e → total t.node t.size (fun v => own' v x) u ≤ w.peak u x) :
    Inv { tree := t, own := own', peak := w.peakAfter e t, stoppedAt := stoppedAt', balance := balance',
          time := now } e := by
  have peak_e : ∀ u, w.peakAfter e t u e = max (w.peak u e) (max (w.tree.node u).cap (t.node u).cap) :=
    fun u => by simp [State.peakAfter]
  have peak_x : ∀ u x, x ≠ e → w.peakAfter e t u x = w.peak u x := fun u x hx => by
    simp [State.peakAfter, hx]
  have bound : ∀ u, u < t.size → use t.node e u ≤ w.peakAfter e t u e := by
    intro u hu
    rw [peak_e]
    rcases huse u hu with h1 | h1
    · by_cases hold : u < w.tree.size
      · have := h.capped u hold; omega
      · have hb := h.shape.blank u (by omega)
        have : use w.tree.node e u = 0 := by
          by_cases he : (w.tree.node u).epoch = e
          · rw [use_fresh he, hb]; rfl
          · rw [use_stale he, hb]; rfl
        omega
    · omega
  have hset : CountersOk t.node t.size e (fun v => own' v e) stoppedAt' :=
    { order := hs.order, consistent := hsp.consistent,
      belowStopped := fun c v hv hu hg => by
        simp only [stoppedBefore, Bool.and_eq_true, decide_eq_true_eq] at hg
        exact hsp.belowStopped c v e hv hu hg.1 hg.2 }
  exact
    { shape := hs, spent := hsp, money := hm,
      capped := fun u hu => Nat.le_trans (bound u hu) (Nat.le_max_left _ _),
      past := fun u x hu => by
        by_cases hx : x = e
        · subst hx; exact Nat.le_trans (hset.total_le_use hu) (bound u hu)
        · show total t.node t.size (fun v => own' v x) u ≤ w.peakAfter e t u x
          rw [peak_x u x hx]; exact hpast u x hu hx
      peakBlank := fun u x hu => by
        have hu' : w.tree.size ≤ u := Nat.le_trans hsize hu
        show w.peakAfter e t u x = 0
        by_cases hx : x = e
        · subst hx
          rw [peak_e, h.peakBlank u x hu', h.shape.blank u hu', hs.blank u hu]; rfl
        · rw [peak_x u x hx]; exact h.peakBlank u x hu' }

/-! ### A later epoch -/

theorem Shape.laterEpoch {f : Nat → Node} {n e e' : Nat} {stoppedAt : Nat → Nat} (h : Shape f n e stoppedAt)
    (hle : e ≤ e') : Shape f n e' stoppedAt :=
  { h with
    fresh := fun u hu => Nat.le_trans (h.fresh u hu) hle
    stoppedLe := fun u hu hc => Nat.le_trans (h.stoppedLe u hu hc) hle }

theorem Inv.laterEpoch {w : State} {e e' : Nat} (h : Inv w e) (hle : e ≤ e') : Inv w e' := by
  by_cases heq : e = e'
  · subst heq; exact h
  · have hlt : e < e' := by omega
    have hz : ∀ v, w.own v e' = 0 := fun v => h.spent.noFuture v e' hlt
    exact
      { shape := h.shape.laterEpoch hle
        spent :=
          { consistent := Consistent.laterEpoch h.shape hlt hz
            belowStopped := h.spent.belowStopped
            noFuture := fun v x hx => h.spent.noFuture v x (by omega)
            noUnknown := h.spent.noUnknown }
        money :=
          { funds := by
              have h1 : w.tree.fundsEpoch ≠ e' := by have := h.money.fundsFresh; omega
              have h2 : total w.tree.node w.tree.size (fun v => w.own v e') 0 = 0 := by
                apply sum_eq_zero; intro v _; simp [hz v]
              rw [h2]; simp [Tree.fundsAt, h1]
            fundsFresh := Nat.le_trans h.money.fundsFresh hle
            reservationNode := fun i hi => ⟨(h.money.reservationNode i hi).1, Nat.le_trans (h.money.reservationNode i hi).2 hle⟩
            reservedLe := h.money.reservedLe
            balance := h.money.balance }
        capped := fun u hu => by
          have h1 : (w.tree.node u).epoch ≠ e' := by have := h.shape.fresh u hu; omega
          rw [use_stale h1]
          have h2 := h.shape.childFloorsLe u hu
          have h3 := h.shape.floorLe u hu
          omega
        past := h.past
        peakBlank := h.peakBlank }

/-! ### Money in, money out -/

theorem Inv.deposit {w : State} {e a now : Nat} (h : Inv w e) :
    let t : Tree := { w.tree with free := w.tree.free + a, funds := w.tree.fundsAt e + a, fundsEpoch := e }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance + a,
          time := now } e := by
  intro t
  refine h.build (t := t) h.shape h.spent ?_ (Nat.le_refl _) (fun u _ => Or.inl (Nat.le_refl _))
    (fun u x hu _ => h.past u x hu)
  have h1 := h.money.funds
  have h2 := h.money.balance
  exact
    { funds := by
        show t.fundsAt e = w.tree.free + a + total w.tree.node w.tree.size (fun v => w.own v e) 0
        simp only [t, Tree.fundsAt, ite_true] at h1 ⊢; omega
      fundsFresh := Nat.le_refl _
      reservationNode := h.money.reservationNode
      reservedLe := h.money.reservedLe
      balance := by
        show w.balance + a = w.tree.free + a + sum w.tree.reservationCount (fun i => (w.tree.reservation i).left)
        omega }

theorem Inv.withdraw {w : State} {e a now : Nat} (h : Inv w e) (ha : a ≤ w.tree.free) :
    let t : Tree := { w.tree with free := w.tree.free - a, funds := w.tree.fundsAt e - a, fundsEpoch := e }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance - a,
          time := now } e := by
  intro t
  refine h.build (t := t) h.shape h.spent ?_ (Nat.le_refl _) (fun u _ => Or.inl (Nat.le_refl _))
    (fun u x hu _ => h.past u x hu)
  have h1 := h.money.funds
  have h2 := h.money.balance
  exact
    { funds := by
        show t.fundsAt e = w.tree.free - a + total w.tree.node w.tree.size (fun v => w.own v e) 0
        simp only [t, Tree.fundsAt, ite_true] at h1 ⊢; omega
      fundsFresh := Nat.le_refl _
      reservationNode := h.money.reservationNode
      reservedLe := h.money.reservedLe
      balance := by
        show w.balance - a = w.tree.free - a + sum w.tree.reservationCount (fun i => (w.tree.reservation i).left)
        omega }

/-! ### Requests that only touch flags -/

theorem Inv.flags {w : State} {e now : Nat} {f : Nat → Node} {al : Nat → Nat → Bool} (h : Inv w e)
    (hc : ∀ u, (f u).parent = (w.tree.node u).parent ∧ (f u).cap = (w.tree.node u).cap
      ∧ (f u).floor = (w.tree.node u).floor ∧ (f u).childFloors = (w.tree.node u).childFloors
      ∧ (f u).used = (w.tree.node u).used ∧ (f u).epoch = (w.tree.node u).epoch
      ∧ (f u).stopped = (w.tree.node u).stopped)
    (hb : ∀ u, w.tree.size ≤ u → f u = blank) :
    let t : Tree := { w.tree with node := f, allowed := al }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance,
          time := now } e := by
  intro t
  have hp : ∀ c, (f c).parent = (w.tree.node c).parent := fun c => (hc c).1
  have hu : ∀ c, use f e c = use w.tree.node e c := by
    intro c
    obtain ⟨_, _, _, h4, h5, h6, _⟩ := hc c
    by_cases he : (w.tree.node c).epoch = e
    · rw [use_fresh he, use_fresh (h6.trans he), h5]
    · rw [use_stale he, use_stale (by rw [h6]; exact he), h4]
  have hund : ∀ a b, under f a b = under w.tree.node a b := fun a b => under_congr fun c _ => hp c
  have htot : ∀ x u, total f w.tree.size (fun v => w.own v x) u
      = total w.tree.node w.tree.size (fun v => w.own v x) u := fun x u =>
    total_congr (fun c _ => hp c) (fun _ _ => rfl)
  have ht : ∀ c, childCost f w.stoppedAt e c = childCost w.tree.node w.stoppedAt e c := by
    intro c
    obtain ⟨_, _, h3, _, _, _, h7⟩ := hc c
    simp [childCost, stoppedBefore, Node.cost, hu, h3, h7]
  have hpr : ∀ c, countedFloor f c = countedFloor w.tree.node c := by
    intro c; simp [countedFloor, (hc c).2.2.1, (hc c).2.2.2.2.2.2]
  refine h.build (t := t) ?_ ?_ ?_ (Nat.le_refl _) (fun u _ => Or.inl (Nat.le_of_eq (hu u))) ?_
  · exact
      { pos := h.shape.pos
        order := h.shape.order.congr hp
        childFloors := fun u hun => by
          show (f u).childFloors = _
          rw [(hc u).2.2.2.1, h.shape.childFloors u hun]
          exact (childSum_congr (fun c _ _ => hp c) (fun c _ _ _ => hpr c)).symm
        childFloorsLe := fun u hun => by
          show (f u).childFloors ≤ (f u).floor
          rw [(hc u).2.2.2.1, (hc u).2.2.1]; exact h.shape.childFloorsLe u hun
        floorLe := fun u hun => by
          show (f u).floor ≤ (f u).cap
          rw [(hc u).2.1, (hc u).2.2.1]; exact h.shape.floorLe u hun
        rootFloor := by
          show (f 0).floor = (f 0).cap
          rw [(hc 0).2.1, (hc 0).2.2.1]; exact h.shape.rootFloor
        fresh := fun u hun => by
          show (f u).epoch ≤ e
          rw [(hc u).2.2.2.2.2.1]; exact h.shape.fresh u hun
        stoppedLe := fun u hun hstop => h.shape.stoppedLe u hun (by rw [← (hc u).2.2.2.2.2.2]; exact hstop)
        blank := hb }
  · exact
      { consistent := h.spent.consistent.same hp hu (fun c _ _ => ht c)
        belowStopped := fun c v x hv hcv hstop hx =>
          h.spent.belowStopped c v x hv (by rw [← hund]; exact hcv) (by rw [← (hc c).2.2.2.2.2.2]; exact hstop) hx
        noFuture := h.spent.noFuture
        noUnknown := h.spent.noUnknown }
  · exact
      { funds := by
          show w.tree.fundsAt e = w.tree.free + total f w.tree.size (fun v => w.own v e) 0
          rw [htot]; exact h.money.funds
        fundsFresh := h.money.fundsFresh
        reservationNode := h.money.reservationNode
        reservedLe := h.money.reservedLe
        balance := h.money.balance }
  · intro u x hun _
    show total f w.tree.size (fun v => w.own v x) u ≤ _
    rw [htot]; exact h.past u x hun

end Leash
