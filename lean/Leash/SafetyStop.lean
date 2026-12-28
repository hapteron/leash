import Leash.SafetySpend

/-! # Stopping a node keeps every fact -/

namespace Leash

/-- Requests that change no money, no reservation and no committed amount. -/
theorem Money.frame {t t' : Tree} {e balance : Nat} {own : Nat → Nat → Nat} (h : Money t e own balance)
    (hfree : t'.free = t.free) (hfunds : t'.funds = t.funds) (hep : t'.fundsEpoch = t.fundsEpoch)
    (hcount : t'.reservationCount = t.reservationCount) (hres : t'.reservation = t.reservation) (hsize : t.size ≤ t'.size)
    (htot : total t'.node t'.size (fun v => own v e) 0 = total t.node t.size (fun v => own v e) 0) :
    Money t' e own balance where
  funds := by
    have : t'.fundsAt e = t.fundsAt e := by simp [Tree.fundsAt, hfree, hfunds, hep]
    rw [this, hfree, htot]; exact h.funds
  fundsFresh := by rw [hep]; exact h.fundsFresh
  reservationNode i hi := by
    rw [hres]; rw [hcount] at hi
    exact ⟨Nat.lt_of_lt_of_le (h.reservationNode i hi).1 hsize, (h.reservationNode i hi).2⟩
  reservedLe v x := by rw [hcount, hres]; exact h.reservedLe v x
  balance := by rw [hfree, hcount, hres]; exact h.balance

/-! ### Stopping -/

section stopped
variable {w : State} {e v : Nat}

/-- Stopping a second time changes nothing. -/
theorem doStop_of_stopped {t : Tree} {e v : Nat} (hs : (t.node v).stopped = true) : t.doStop e v = t := by
  simp [Tree.doStop, hs]

theorem doStop_node (t : Tree) (e : Nat) {v : Nat} (hs : (t.node v).stopped = false) (u : Nat) : (t.doStop e v).node u =
    if u = v then { (if v = 0 then t.node else replaceChildFloor e t.node (t.node v).parent (t.node v).floor 0) v
      with stopped := true }
    else (if v = 0 then t.node else replaceChildFloor e t.node (t.node v).parent (t.node v).floor 0) u := by
  simp only [Tree.doStop, hs, Bool.false_eq_true, ite_false, upd]

theorem doStop_parent (t : Tree) (e v u : Nat) : ((t.doStop e v).node u).parent = (t.node u).parent := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]
  | false => ?_
  rw [doStop_node t e hs]
  by_cases hv : v = 0
  · subst hv; by_cases hu : u = 0 <;> simp [hu]
  · by_cases hu : u = v
    · subst hu; simp [hv, replaceChildFloor_parent]
    · simp [hv, hu, replaceChildFloor_parent]

theorem doStop_floor (t : Tree) (e v u : Nat) : ((t.doStop e v).node u).floor = (t.node u).floor := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]
  | false => ?_
  rw [doStop_node t e hs]
  by_cases hv : v = 0
  · subst hv; by_cases hu : u = 0 <;> simp [hu]
  · by_cases hu : u = v
    · subst hu; simp [hv, replaceChildFloor_floor]
    · simp [hv, hu, replaceChildFloor_floor]

theorem doStop_cap (t : Tree) (e v u : Nat) : ((t.doStop e v).node u).cap = (t.node u).cap := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]
  | false => ?_
  rw [doStop_node t e hs]
  by_cases hv : v = 0
  · subst hv; by_cases hu : u = 0 <;> simp [hu]
  · by_cases hu : u = v
    · subst hu; simp [hv, replaceChildFloor_cap]
    · simp [hv, hu, replaceChildFloor_cap]

theorem doStop_stopped_self (t : Tree) (e v : Nat) : ((t.doStop e v).node v).stopped = true := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]; exact hs
  | false => rw [doStop_node t e hs]; simp

theorem doStop_stopped_other (t : Tree) (e : Nat) {v u : Nat} (h : u ≠ v) :
    ((t.doStop e v).node u).stopped = (t.node u).stopped := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]
  | false => ?_
  rw [doStop_node t e hs]
  by_cases hv : v = 0
  · subst hv; simp [h]
  · simp [hv, h, replaceChildFloor_stopped]

theorem doStop_epoch (t : Tree) (e v u : Nat) : ((t.doStop e v).node u).epoch = (t.node u).epoch
    ∨ ((t.doStop e v).node u).epoch = e := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]; exact Or.inl rfl
  | false => ?_
  rw [doStop_node t e hs]
  by_cases hv : v = 0
  · subst hv; by_cases hu : u = 0 <;> simp [hu]
  · have := replaceChildFloor_epoch e t.node (t.node v).parent (t.node v).floor 0 u
    by_cases hu : u = v
    · subst hu; simpa [hv] using this
    · simpa [hv, hu] using this

theorem use_doStop (t : Tree) (e v u : Nat) : use (t.doStop e v).node e u = use t.node e u := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]
  | false => ?_
  have h1 : use (t.doStop e v).node e u
      = use (if v = 0 then t.node else replaceChildFloor e t.node (t.node v).parent (t.node v).floor 0) e u := by
    by_cases hu : u = v
    · subst hu
      have hn := doStop_node t e hs u
      simp only [ite_true] at hn
      generalize (if u = 0 then t.node else replaceChildFloor e t.node (t.node u).parent (t.node u).floor 0) = g at hn ⊢
      by_cases he : (g u).epoch = e
      · rw [use_fresh he, use_fresh (by rw [hn]; exact he), hn]
      · rw [use_stale he, use_stale (by rw [hn]; exact he), hn]
    · exact use_congr (by rw [doStop_node t e hs]; simp [hu])
  rw [h1]
  by_cases hv : v = 0
  · simp [hv]
  · simp [hv, use_replaceChildFloor]

theorem doStop_childFloors_other (t : Tree) (e : Nat) {v u : Nat} (h : v = 0 ∨ u ≠ (t.node v).parent) :
    ((t.doStop e v).node u).childFloors = (t.node u).childFloors := by
  cases hs : (t.node v).stopped with
  | true => rw [doStop_of_stopped hs]
  | false => ?_
  rw [doStop_node t e hs]
  by_cases hv : v = 0
  · subst hv; by_cases hu : u = 0 <;> simp [hu]
  · have hup : u ≠ (t.node v).parent := h.resolve_left hv
    by_cases hu : u = v
    · subst hu; simp [hv, replaceChildFloor_other _ _ _ _ hup]
    · simp [hv, hu, replaceChildFloor_other _ _ _ _ hup]

theorem doStop_childFloors_parent (t : Tree) (e : Nat) {v : Nat} (hs : (t.node v).stopped = false) (h0 : v ≠ 0)
    (hp : (t.node v).parent ≠ v) :
    ((t.doStop e v).node (t.node v).parent).childFloors = (t.node (t.node v).parent).childFloors - (t.node v).floor := by
  rw [doStop_node t e hs]
  simp only [hp, h0, ite_false]
  rw [replaceChildFloor_childFloors _ _ _ _ _ (fun h => by omega)]; rfl

theorem Inv.stopNode {now : Nat} (h : Inv w e) (hv : v < w.tree.size) :
    Inv { tree := w.tree.doStop e v, own := w.own, peak := w.peakAfter e (w.tree.doStop e v),
          stoppedAt := if (w.tree.node v).stopped then w.stoppedAt else upd w.stoppedAt v e, balance := w.balance,
          time := now } e := by
  cases hc : (w.tree.node v).stopped with
  | true =>
    rw [doStop_of_stopped hc]
    exact h.flags (f := w.tree.node) (al := w.tree.allowed) (fun u => by simp) h.shape.blank
  | false => ?_
  simp only [Bool.false_eq_true, ite_false]
  have hpar := doStop_parent w.tree e v
  have hund : ∀ a b, under (w.tree.doStop e v).node a b = under w.tree.node a b :=
    fun a b => under_congr fun c _ => hpar c
  have htot : ∀ x u, total (w.tree.doStop e v).node w.tree.size (fun c => w.own c x) u
      = total w.tree.node w.tree.size (fun c => w.own c x) u := fun x u =>
    total_congr (fun c _ => hpar c) (fun _ _ => rfl)
  have hprom : ∀ c, c ≠ v → countedFloor (w.tree.doStop e v).node c = countedFloor w.tree.node c := fun c hcv => by
    simp [countedFloor, doStop_stopped_other _ _ hcv, doStop_floor]
  have hpromv : countedFloor (w.tree.doStop e v).node v = 0 := by simp [countedFloor, doStop_stopped_self]
  have hpromv' : countedFloor w.tree.node v = (w.tree.node v).floor := by simp [countedFloor, hc]
  refine h.build (t := w.tree.doStop e v) ?_ ?_ ?_ (Nat.le_refl _)
    (fun u _ => Or.inl (Nat.le_of_eq (use_doStop _ _ _ _))) (fun u x hu _ => ?_)
  · refine
      { pos := h.shape.pos
        order := h.shape.order.congr hpar
        childFloors := fun u hu => ?_
        childFloorsLe := fun u hu => ?_
        floorLe := fun u hu => by rw [doStop_floor, doStop_cap]; exact h.shape.floorLe u hu
        rootFloor := by rw [doStop_floor, doStop_cap]; exact h.shape.rootFloor
        fresh := fun u hu => by
          rcases doStop_epoch w.tree e v u with h1 | h1
          · rw [h1]; exact h.shape.fresh u hu
          · omega
        stoppedLe := fun u hu hcu => by
          by_cases huv : u = v
          · subst huv; rw [upd_same]; exact Nat.le_refl _
          · rw [upd_other _ _ huv]
            exact h.shape.stoppedLe u hu (by rw [← doStop_stopped_other w.tree e huv]; exact hcu)
        blank := fun u hu => ?_ }
    · have hu' : u < w.tree.size := hu
      show _ = childSum (w.tree.doStop e v).node w.tree.size u _
      by_cases h0 : v = 0
      · rw [doStop_childFloors_other _ _ (Or.inl h0), h.shape.childFloors u hu']
        exact (childSum_congr (fun c _ _ => hpar c) (fun c _ hc0 _ => hprom c (by omega))).symm
      · have hlt := h.shape.order v (by omega) hv
        by_cases hup : u = (w.tree.node v).parent
        · subst hup
          have h1 := childSum_change (f := w.tree.node) (g := (w.tree.doStop e v).node)
            (s := countedFloor (w.tree.doStop e v).node) (t := countedFloor w.tree.node) hv h0
            (fun c _ _ => hpar c) (fun c _ hcv => hprom c hcv)
          rw [doStop_childFloors_parent _ _ hc h0 (by omega), h.shape.childFloors _ hu']
          rw [hpromv, hpromv'] at h1
          omega
        · rw [doStop_childFloors_other _ _ (Or.inr hup), h.shape.childFloors u hu']
          exact (childSum_congr (fun c _ _ => hpar c) (fun c _ _ hcp => hprom c (by
            intro hcv; subst hcv; exact hup hcp.symm))).symm
    · have hu' : u < w.tree.size := hu
      rw [doStop_floor]
      refine Nat.le_trans ?_ (h.shape.childFloorsLe u hu')
      by_cases hup : v ≠ 0 ∧ u = (w.tree.node v).parent
      · obtain ⟨h0, hup⟩ := hup
        subst hup
        have hlt := h.shape.order v (by omega) hv
        rw [doStop_childFloors_parent _ _ hc h0 (by omega)]; omega
      · rw [doStop_childFloors_other]
        · exact Nat.le_refl _
        · by_cases h0 : v = 0
          · exact Or.inl h0
          · exact Or.inr fun hh => hup ⟨h0, hh⟩
    · have hu' : w.tree.size ≤ u := hu
      have huv : u ≠ v := by omega
      rw [doStop_node _ _ hc]
      simp only [huv, ite_false]
      by_cases h0 : v = 0
      · simp [h0, h.shape.blank u hu']
      · have hlt := h.shape.order v (by omega) hv
        simp only [h0, ite_false]
        rw [replaceChildFloor_other _ _ _ _ (by omega)]
        exact h.shape.blank u hu'
  · exact
      { consistent := h.spent.consistent.same hpar (use_doStop _ _ _) (fun c _ _ => by
          have hfl := doStop_floor w.tree e v c
          have hus := use_doStop w.tree e v c
          by_cases hcv : c = v
          · subst hcv
            rw [childCost_not_before (f := w.tree.node) (not_stoppedBefore_of_not_stopped hc)]
            have : stoppedBefore (w.tree.doStop e c).node (upd w.stoppedAt c e) e c = false := by
              simp [stoppedBefore, upd_same]
            rw [childCost_not_before this, hus]; simp [Node.cost, hfl]
          · simp [childCost, stoppedBefore, doStop_stopped_other _ _ hcv, upd_other _ _ hcv, Node.cost, hfl, hus])
        belowStopped := fun c d x hd hu hstop hx => by
          rw [hund] at hu
          by_cases hcv : c = v
          · subst hcv; rw [upd_same] at hx; exact h.spent.noFuture d x hx
          · rw [upd_other _ _ hcv] at hx
            rw [doStop_stopped_other _ _ hcv] at hstop
            exact h.spent.belowStopped c d x hd hu hstop hx
        noFuture := h.spent.noFuture
        noUnknown := h.spent.noUnknown }
  · exact h.money.frame rfl rfl rfl rfl rfl (Nat.le_refl _) (htot e 0)
  · show total (w.tree.doStop e v).node w.tree.size (fun c => w.own c x) u ≤ _
    rw [htot]; exact h.past u x hu

end stopped

end Leash
