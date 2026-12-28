import Leash.SafetyAddNode

/-! # Changing a node's limits keeps every fact -/

namespace Leash

theorem Inv.setLimits_root {w : State} {e now cap expiry : Nat} (h : Inv w e)
    (hle : (w.tree.node 0).childFloors ≤ cap) :
    let t : Tree := { w.tree with
      node := upd w.tree.node 0 { w.tree.node 0 with cap := cap, floor := cap, expiry := expiry } }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance,
          time := now } e := by
  intro t
  have hpos := h.shape.pos
  have told : ∀ u, u ≠ 0 → t.node u = w.tree.node u := fun u hu => upd_other _ _ hu
  have t0 : t.node 0 = { w.tree.node 0 with cap := cap, floor := cap, expiry := expiry } := by
    simp only [t, upd_same]
  have tpar : ∀ c, (t.node c).parent = (w.tree.node c).parent := fun c => by
    by_cases hc : c = 0
    · subst hc; rw [t0]
    · rw [told c hc]
  have tuse : ∀ c, use t.node e c = use w.tree.node e c := fun c => by
    by_cases hc : c = 0
    · subst hc
      by_cases he : (w.tree.node 0).epoch = e
      · rw [use_fresh he, use_fresh (by rw [t0]; exact he), t0]
      · rw [use_stale he, use_stale (by rw [t0]; exact he), t0]
    · exact use_congr (told c hc)
  have ttot : ∀ x u, total t.node w.tree.size (fun v => w.own v x) u
      = total w.tree.node w.tree.size (fun v => w.own v x) u := fun x u =>
    total_congr (fun c _ => tpar c) (fun _ _ => rfl)
  refine h.build (t := t) ?_ ?_ (h.money.frame rfl rfl rfl rfl rfl (Nat.le_refl _) (ttot e 0))
    (Nat.le_refl _) (fun u _ => Or.inl (Nat.le_of_eq (tuse u))) (fun u x hu _ => ?_)
  · refine
      { pos := hpos
        order := h.shape.order.congr tpar
        childFloors := fun u hu => ?_
        childFloorsLe := fun u hu => ?_
        floorLe := fun u hu => ?_
        rootFloor := by rw [t0]
        fresh := fun u hu => ?_
        stoppedLe := fun u hu hc => ?_
        blank := fun u hu => ?_ }
    · have hu' : u < w.tree.size := hu
      show _ = childSum t.node w.tree.size u (countedFloor t.node)
      rw [childSum_congr (f := w.tree.node) (t := countedFloor w.tree.node) (fun c _ _ => tpar c)
        (fun c _ hc0 _ => by simp [countedFloor, told c hc0]), ← h.shape.childFloors u hu']
      by_cases h0 : u = 0
      · subst h0; rw [t0]
      · rw [told u h0]
    · by_cases h0 : u = 0
      · subst h0; rw [t0]; exact hle
      · rw [told u h0]; exact h.shape.childFloorsLe u hu
    · by_cases h0 : u = 0
      · subst h0; rw [t0]; exact Nat.le_refl _
      · rw [told u h0]; exact h.shape.floorLe u hu
    · by_cases h0 : u = 0
      · subst h0; rw [t0]; exact h.shape.fresh 0 hu
      · rw [told u h0]; exact h.shape.fresh u hu
    · by_cases h0 : u = 0
      · subst h0; rw [t0] at hc; exact h.shape.stoppedLe 0 hu hc
      · rw [told u h0] at hc; exact h.shape.stoppedLe u hu hc
    · have hu' : w.tree.size ≤ u := hu
      rw [told u (by omega)]; exact h.shape.blank u hu'
  · exact
      { consistent := h.spent.consistent.same tpar tuse (fun c _ hc0 => by
          simp [childCost, stoppedBefore, tuse, told c hc0])
        belowStopped := fun c d x hd hu hc hx => by
          rw [under_congr (fun c _ => tpar c)] at hu
          refine h.spent.belowStopped c d x hd hu ?_ hx
          by_cases h0 : c = 0
          · subst h0; rw [t0] at hc; exact hc
          · rw [told c h0] at hc; exact hc
        noFuture := h.spent.noFuture
        noUnknown := h.spent.noUnknown }
  · show total t.node w.tree.size (fun v => w.own v x) u ≤ _
    rw [ttot]; exact h.past u x hu

theorem charge_zero (limit e : Nat) (f : Nat → Node) (v : Nat) : charge limit e f v 0 = some f := by
  rw [charge_eq]; simp

theorem refund_zero (e : Nat) (f : Nat → Node) (v : Nat) : refund e f v 0 = f := by
  rw [refund_eq]; simp

theorem Inv.setLimits {w : State} {e now v cap floor expiry : Nat} {g r : Nat → Node} (h : Inv w e)
    (hv : v < w.tree.size) (h0 : v ≠ 0)
    (hstop : ∀ u, under w.tree.node u v = true → (w.tree.node u).stopped = false)
    (h1 : (w.tree.node v).childFloors ≤ floor) (h2 : floor ≤ cap)
    (h3 : (w.tree.node (w.tree.node v).parent).childFloors - (w.tree.node v).floor + floor
      ≤ (w.tree.node (w.tree.node v).parent).floor)
    (hg : charge (w.tree.fundsAt e) e
      (upd w.tree.node v { w.tree.node v with cap := cap, floor := floor, expiry := expiry })
      (w.tree.node v).parent
      (max floor (use w.tree.node e v) - max (w.tree.node v).floor (use w.tree.node e v)) = some g)
    (hgg : refund e g (w.tree.node v).parent
      (max (w.tree.node v).floor (use w.tree.node e v) - max floor (use w.tree.node e v)) = r) :
    let t : Tree := { w.tree with
      node := replaceChildFloor e r (w.tree.node v).parent (w.tree.node v).floor floor }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance,
          time := now } e := by
  intro t
  have hlt := h.shape.order v (by omega) hv
  -- the edit at `v`
  have f1old : ∀ u, u ≠ v → upd w.tree.node v { w.tree.node v with cap := cap, floor := floor, expiry := expiry } u
      = w.tree.node u := fun u hu => upd_other _ _ hu
  have f1v : upd w.tree.node v { w.tree.node v with cap := cap, floor := floor, expiry := expiry } v
      = { w.tree.node v with cap := cap, floor := floor, expiry := expiry } := upd_same _ _ _
  generalize upd w.tree.node v { w.tree.node v with cap := cap, floor := floor, expiry := expiry } = f1
    at hg f1old f1v
  have f1par : ∀ c, (f1 c).parent = (w.tree.node c).parent := fun c => by
    by_cases hc : c = v
    · subst hc; rw [f1v]
    · rw [f1old c hc]
  have f1stopped : ∀ c, (f1 c).stopped = (w.tree.node c).stopped := fun c => by
    by_cases hc : c = v
    · subst hc; rw [f1v]
    · rw [f1old c hc]
  have f1prom : ∀ c, (f1 c).childFloors = (w.tree.node c).childFloors := fun c => by
    by_cases hc : c = v
    · subst hc; rw [f1v]
    · rw [f1old c hc]
  have f1epoch : ∀ c, (f1 c).epoch = (w.tree.node c).epoch := fun c => by
    by_cases hc : c = v
    · subst hc; rw [f1v]
    · rw [f1old c hc]
  have f1use : ∀ c, use f1 e c = use w.tree.node e c := fun c => by
    by_cases hc : c = v
    · subst hc
      by_cases he : (w.tree.node c).epoch = e
      · rw [use_fresh he, use_fresh (by rw [f1v]; exact he), f1v]
      · rw [use_stale he, use_stale (by rw [f1v]; exact he), f1v]
    · exact use_congr (f1old c hc)
  have hcv : (w.tree.node v).stopped = false := hstop v (under_refl v)
  -- the counters after the edit: only that of the parent is wrong
  have hb2 : Consistent f1 w.tree.size e (fun c => w.own c e) w.stoppedAt (w.tree.node v).parent
      (max floor (use w.tree.node e v) - max (w.tree.node v).floor (use w.tree.node e v))
      (max (w.tree.node v).floor (use w.tree.node e v) - max floor (use w.tree.node e v)) := by
    refine ((h.spent.consistent.done (w := v)).move hv (fun _ => hlt) f1par (fun c _ => f1use c) ?_ ?_ ?_).2 h0
    · intro c hc; simp [childCost, stoppedBefore, f1old c hc, f1use]
    · rw [f1use]
    · rw [childCost_not_before (f := w.tree.node) (not_stoppedBefore_of_not_stopped hcv),
        childCost_not_before (f := f1) (not_stoppedBefore_of_not_stopped (by rw [f1stopped]; exact hcv)), f1use, f1v]
      simp only [Node.cost]; omega
  have hund1 : ∀ a b, under f1 a b = under w.tree.node a b := fun a b => under_congr fun c _ => f1par c
  have hl1 : ∀ u, under f1 u (w.tree.node v).parent = true → stoppedBefore f1 w.stoppedAt e u = false := by
    intro u hu
    rw [hund1] at hu
    exact not_stoppedBefore_of_not_stopped (by rw [f1stopped]; exact hstop u (under_parent h0 hlt hu))
  have hord1 : Ordered f1 w.tree.size := h.shape.order.congr f1par
  have hw1 := charge_walked hg
  have hw2 : Walked e g r (w.tree.node v).parent := by rw [← hgg]; exact refund_walked _ _ _ _
  have hbr : Consistent r w.tree.size e (fun c => w.own c e) w.stoppedAt 0 0 0 := by
    rcases Nat.le_total (max (w.tree.node v).floor (use w.tree.node e v)) (max floor (use w.tree.node e v)) with hh | hh
    · have hz : max (w.tree.node v).floor (use w.tree.node e v) - max floor (use w.tree.node e v) = 0 := by omega
      rw [hz, refund_zero] at hgg; subst hgg
      rw [hz] at hb2
      exact charge_consistent hord1 (by omega) hl1 hb2 hg
    · have hz : max floor (use w.tree.node e v) - max (w.tree.node v).floor (use w.tree.node e v) = 0 := by omega
      rw [hz, charge_zero] at hg; cases hg
      rw [hz] at hb2
      rw [← hgg]
      exact refund_consistent hord1 (by omega) hl1 hb2
  have rcfg : ∀ u, (r u).config = (f1 u).config := fun u => (hw2.config u).trans (hw1.config u)
  have hrb := hbr.replaceChildFloor (w.tree.node v).parent (w.tree.node v).floor floor
  have tpar : ∀ c, (t.node c).parent = (w.tree.node c).parent := fun c => by
    show (replaceChildFloor e r _ _ _ c).parent = _
    rw [replaceChildFloor_parent, config_parent (rcfg c), f1par]
  have tstopped : ∀ c, (t.node c).stopped = (w.tree.node c).stopped := fun c => by
    show (replaceChildFloor e r _ _ _ c).stopped = _
    rw [replaceChildFloor_stopped, config_stopped (rcfg c), f1stopped]
  have tfloor : ∀ c, c ≠ v → (t.node c).floor = (w.tree.node c).floor := fun c hc => by
    show (replaceChildFloor e r _ _ _ c).floor = _
    rw [replaceChildFloor_floor, config_floor (rcfg c), f1old c hc]
  have tfloorv : (t.node v).floor = floor := by
    show (replaceChildFloor e r _ _ _ v).floor = _
    rw [replaceChildFloor_floor, config_floor (rcfg v), f1v]
  have tcap : ∀ c, c ≠ v → (t.node c).cap = (w.tree.node c).cap := fun c hc => by
    show (replaceChildFloor e r _ _ _ c).cap = _
    rw [replaceChildFloor_cap, config_cap (rcfg c), f1old c hc]
  have tcapv : (t.node v).cap = cap := by
    show (replaceChildFloor e r _ _ _ v).cap = _
    rw [replaceChildFloor_cap, config_cap (rcfg v), f1v]
  have tprom : ∀ u, u ≠ (w.tree.node v).parent → (t.node u).childFloors = (w.tree.node u).childFloors :=
    fun u hu => by
      show (replaceChildFloor e r _ _ _ u).childFloors = _
      rw [replaceChildFloor_other _ _ _ _ hu, config_childFloors (rcfg u), f1prom]
  have tpromp : (t.node (w.tree.node v).parent).childFloors
      = (w.tree.node (w.tree.node v).parent).childFloors - (w.tree.node v).floor + floor := by
    show (replaceChildFloor e r _ _ _ _).childFloors = _
    rw [replaceChildFloor_childFloors, config_childFloors (rcfg _), f1prom]
  have tcounted : ∀ c, c ≠ v → countedFloor t.node c = countedFloor w.tree.node c := fun c hc => by
    simp [countedFloor, tstopped c, tfloor c hc]
  have tund : ∀ a b, under t.node a b = under w.tree.node a b := fun a b => under_congr fun c _ => tpar c
  have ttot : ∀ x u, total t.node w.tree.size (fun c => w.own c x) u
      = total w.tree.node w.tree.size (fun c => w.own c x) u := fun x u =>
    total_congr (fun c _ => tpar c) (fun _ _ => rfl)
  refine h.build (t := t) ?_ ?_ (h.money.frame rfl rfl rfl rfl rfl (Nat.le_refl _) (ttot e 0))
    (Nat.le_refl _) ?_ (fun u x hu _ => ?_)
  · refine
      { pos := h.shape.pos
        order := h.shape.order.congr tpar
        childFloors := fun u hu => ?_
        childFloorsLe := fun u hu => ?_
        floorLe := fun u hu => ?_
        rootFloor := by rw [tfloor 0 (fun hh => h0 hh.symm), tcap 0 (fun hh => h0 hh.symm)]; exact h.shape.rootFloor
        fresh := fun u hu => ?_
        stoppedLe := fun u hu hc => h.shape.stoppedLe u hu (by rw [← tstopped u]; exact hc)
        blank := fun u hu => ?_ }
    · have hu' : u < w.tree.size := hu
      show _ = childSum t.node w.tree.size u (countedFloor t.node)
      by_cases hup : u = (w.tree.node v).parent
      · subst hup
        have hk := childSum_change (f := w.tree.node) (g := t.node) (s := countedFloor t.node)
          (t := countedFloor w.tree.node) hv h0 (fun c _ _ => tpar c) (fun c _ hcv' => tcounted c hcv')
        have e1 : countedFloor w.tree.node v = (w.tree.node v).floor := by simp [countedFloor, hcv]
        have e2 : countedFloor t.node v = floor := by simp [countedFloor, tstopped, hcv, tfloorv]
        have e3 : (w.tree.node v).floor ≤ (w.tree.node (w.tree.node v).parent).childFloors := by
          rw [h.shape.childFloors _ hu']
          have := le_sum (fun c => if c ≠ 0 ∧ (w.tree.node c).parent = (w.tree.node v).parent
            then countedFloor w.tree.node c else 0) hv
          simp only [e1] at this
          simpa [childSum, h0] using this
        rw [e1, e2] at hk
        rw [tpromp]
        have e4 := h.shape.childFloors _ hu'
        omega
      · rw [tprom u hup, h.shape.childFloors u hu']
        exact (childSum_congr (fun c _ _ => tpar c) (fun c _ _ hcp => tcounted c (by
          intro hh; subst hh; exact hup hcp.symm))).symm
    · by_cases huv : u = v
      · subst huv
        rw [tprom u (by omega), tfloorv]; exact h1
      · rw [tfloor u huv]
        by_cases hup : u = (w.tree.node v).parent
        · subst hup; rw [tpromp]; exact h3
        · rw [tprom u hup]; exact h.shape.childFloorsLe u hu
    · by_cases huv : u = v
      · subst huv; rw [tfloorv, tcapv]; exact h2
      · rw [tfloor u huv, tcap u huv]; exact h.shape.floorLe u hu
    · have hf1 : (f1 u).epoch ≤ e := by rw [f1epoch]; exact h.shape.fresh u hu
      show (replaceChildFloor e r _ _ _ u).epoch ≤ e
      rcases replaceChildFloor_epoch e r (w.tree.node v).parent (w.tree.node v).floor floor u with h7 | h7
      · rw [h7]
        rcases hw2.epoch u with h8 | h8
        · rw [h8]
          rcases hw1.epoch u with h9 | h9 <;> omega
        · omega
      · omega
    · have hu' : w.tree.size ≤ u := hu
      have hn1 : under f1 u (w.tree.node v).parent = false := by
        cases hh : under f1 u (w.tree.node v).parent with
        | false => rfl
        | true => have := under_le hh; omega
      have hn2 : under g u (w.tree.node v).parent = false := by rw [hw1.under]; exact hn1
      show replaceChildFloor e r _ _ _ u = blank
      rw [replaceChildFloor_other _ _ _ _ (by omega), hw2.other u hn2, hw1.other u hn1, f1old u (by omega)]
      exact h.shape.blank u hu'
  · exact
      { consistent := hrb
        belowStopped := fun c d x hd hu hc hx => by
          rw [tund] at hu; rw [tstopped] at hc
          exact h.spent.belowStopped c d x hd hu hc hx
        noFuture := h.spent.noFuture
        noUnknown := h.spent.noUnknown }
  · intro u _
    have e1 : use t.node e u = use r e u := use_replaceChildFloor e r _ _ _ u
    have e2 : use r e u ≤ use g e u := by rw [← hgg]; exact refund_le _ _ _ _ _
    have e3 := (charge_bounds hg u).2.1
    have e4 : (t.node u).cap = (f1 u).cap := by
      show (replaceChildFloor e r _ _ _ u).cap = _
      rw [replaceChildFloor_cap, config_cap (rcfg u)]
    rw [f1use] at e3
    rw [e1, e4]
    omega
  · show total t.node w.tree.size (fun c => w.own c x) u ≤ _
    rw [ttot]; exact h.past u x hu

end Leash
