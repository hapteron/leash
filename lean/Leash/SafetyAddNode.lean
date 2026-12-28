import Leash.SafetyStop

/-! # Adding a node keeps every fact -/

namespace Leash

/-- Adding one node adds one term, and only to its parent's sum. -/
theorem childSum_addNode {f g : Nat → Node} {n p u : Nat} {s t : Nat → Nat} (hn : n ≠ 0)
    (hpar : ∀ c, c < n → (g c).parent = (f c).parent) (hnew : (g n).parent = p)
    (h : ∀ c, c < n → c ≠ 0 → (f c).parent = u → s c = t c) :
    childSum g (n + 1) u s = childSum f n u t + (if p = u then s n else 0) := by
  have h1 : childSum g (n + 1) u s = childSum g n u s + (if p = u then s n else 0) := by
    simp [childSum, hn, hnew]
  rw [h1, childSum_congr (fun c hc _ => hpar c hc) h]

theorem childSum_none {f : Nat → Node} {n u : Nat} {s : Nat → Nat} (h : ∀ c, c < n → c ≠ 0 → (f c).parent ≠ u) :
    childSum f n u s = 0 := by
  apply sum_eq_zero
  intro c hc
  by_cases h0 : c = 0
  · simp [h0]
  · simp [h c hc h0]

/-- A new node that has committed nothing changes no total. -/
theorem total_addNode {f g : Nat → Node} {n u : Nat} {own : Nat → Nat}
    (hpar : ∀ c, c < n → (g c).parent = (f c).parent) (h0 : own n = 0) :
    total g (n + 1) own u = total f n own u := by
  show sum n _ + _ = _
  simp only [h0, ite_self, Nat.add_zero]
  exact total_congr hpar (fun _ _ => rfl)

theorem Inv.addNode {w : State} {e now p : Nat} {nd : Node} {g : Nat → Node}
    {al : Nat → Nat → Bool} (h : Inv w e) (hp : p < w.tree.size)
    (hstop : ∀ u, under w.tree.node u p = true → (w.tree.node u).stopped = false)
    (hle : (w.tree.node p).childFloors + nd.floor ≤ (w.tree.node p).floor)
    (h1 : nd.parent = p) (h2 : nd.floor ≤ nd.cap) (h3 : nd.childFloors = 0) (h4 : nd.used = 0)
    (h5 : nd.epoch = e) (h6 : nd.stopped = false)
    (hg : charge (w.tree.fundsAt e) e (upd w.tree.node w.tree.size nd) p nd.floor = some g) :
    let t : Tree := { w.tree with
      size := w.tree.size + 1, node := replaceChildFloor e g p 0 nd.floor, allowed := al }
    Inv { tree := t, own := w.own, peak := w.peakAfter e t, stoppedAt := w.stoppedAt, balance := w.balance,
          time := now } e := by
  intro t
  have hpos := h.shape.pos
  have hn0 : w.tree.size ≠ 0 := by omega
  have f1old : ∀ u, u ≠ w.tree.size → upd w.tree.node w.tree.size nd u = w.tree.node u :=
    fun u hu => upd_other _ _ hu
  have f1new : upd w.tree.node w.tree.size nd w.tree.size = nd := upd_same _ _ _
  have hord1 : Ordered (upd w.tree.node w.tree.size nd) (w.tree.size + 1) := by
    intro c hc0 hc
    by_cases hcn : c = w.tree.size
    · subst hcn; rw [f1new, h1]; exact hp
    · rw [f1old c hcn]; exact h.shape.order c hc0 (by omega)
  have hund1 : ∀ a b, b < w.tree.size → under (upd w.tree.node w.tree.size nd) a b = under w.tree.node a b :=
    fun a b hb => under_congr fun c hc => by rw [f1old c (by omega)]
  have hw := charge_walked hg
  have hcfg : ∀ u, u ≠ w.tree.size → (g u).config = (w.tree.node u).config := fun u hu => by
    rw [hw.config u, f1old u hu]
  have hgn : g w.tree.size = nd := by
    rw [hw.other, f1new]
    cases hh : under (upd w.tree.node w.tree.size nd) w.tree.size p with
    | false => rfl
    | true => have := under_le hh; omega
  have hgbig : ∀ u, w.tree.size < u → g u = blank := by
    intro u hu
    rw [hw.other, f1old u (by omega), h.shape.blank u (by omega)]
    cases hh : under (upd w.tree.node w.tree.size nd) u p with
    | false => rfl
    | true => have := under_le hh; omega
  -- the counters right after the node is added, before the parent is charged
  have hb1 : Consistent (upd w.tree.node w.tree.size nd) (w.tree.size + 1) e (fun v => w.own v e) w.stoppedAt
      p nd.floor 0 := by
    intro u hu
    have hk := childSum_addNode (f := w.tree.node) (g := upd w.tree.node w.tree.size nd) (p := p) (u := u)
      (s := childCost (upd w.tree.node w.tree.size nd) w.stoppedAt e) (t := childCost w.tree.node w.stoppedAt e) hn0 (fun c hc => by rw [f1old c (by omega)])
      (by rw [f1new]; exact h1)
      (fun c hc _ _ => by simp [childCost, stoppedBefore, use, f1old c (by omega)])
    have htn : childCost (upd w.tree.node w.tree.size nd) w.stoppedAt e w.tree.size = nd.floor := by
      rw [childCost_not_before (not_stoppedBefore_of_not_stopped (by rw [f1new]; exact h6)), f1new,
        use_fresh (by rw [f1new]; exact h5), f1new, h4]
      simp [Node.cost]
    rw [hk, htn]
    by_cases hun : u = w.tree.size
    · subst hun
      rw [use_fresh (by rw [f1new]; exact h5), f1new, h4]
      have hown := h.spent.noUnknown w.tree.size e (Nat.le_refl _)
      have hk0 : childSum w.tree.node w.tree.size w.tree.size (childCost w.tree.node w.stoppedAt e) = 0 :=
        childSum_none fun c hc hc0 => by have := h.shape.order c (by omega) hc; omega
      have hpn : ¬ (p = w.tree.size) := by omega
      have hpn' : ¬ (w.tree.size = p) := by omega
      simp [hk0, hpn, hpn', hown]
    · have := h.spent.consistent u (by omega)
      rw [use_congr (f1old u hun)]
      by_cases hup : u = p
      · subst hup; simp at this ⊢; omega
      · have hpu : ¬ (p = u) := fun hh => hup hh.symm
        simp [hup, hpu] at this ⊢; exact this
  have hl1 : ∀ u, under (upd w.tree.node w.tree.size nd) u p = true →
      stoppedBefore (upd w.tree.node w.tree.size nd) w.stoppedAt e u = false := by
    intro u hu
    have hup := under_le hu
    rw [hund1 u p hp] at hu
    exact not_stoppedBefore_of_not_stopped (by rw [f1old u (by omega)]; exact hstop u hu)
  have hb2 := (charge_consistent hord1 (by omega) hl1 hb1 hg).replaceChildFloor p 0 nd.floor
  have tpar : ∀ c, c < w.tree.size → (t.node c).parent = (w.tree.node c).parent := fun c hc => by
    show (replaceChildFloor e g p 0 nd.floor c).parent = _
    rw [replaceChildFloor_parent, config_parent (hcfg c (by omega))]
  have tstopped : ∀ c, c ≠ w.tree.size → (t.node c).stopped = (w.tree.node c).stopped := fun c hc => by
    show (replaceChildFloor e g p 0 nd.floor c).stopped = _
    rw [replaceChildFloor_stopped, config_stopped (hcfg c hc)]
  have tfloor : ∀ c, c ≠ w.tree.size → (t.node c).floor = (w.tree.node c).floor := fun c hc => by
    show (replaceChildFloor e g p 0 nd.floor c).floor = _
    rw [replaceChildFloor_floor, config_floor (hcfg c hc)]
  have tcap : ∀ c, c ≠ w.tree.size → (t.node c).cap = (w.tree.node c).cap := fun c hc => by
    show (replaceChildFloor e g p 0 nd.floor c).cap = _
    rw [replaceChildFloor_cap, config_cap (hcfg c hc)]
  have tnew : t.node w.tree.size = nd := by
    show replaceChildFloor e g p 0 nd.floor w.tree.size = nd
    rw [replaceChildFloor_other _ _ _ _ (by omega)]; exact hgn
  have tprom : ∀ u, u ≠ p → u ≠ w.tree.size → (t.node u).childFloors = (w.tree.node u).childFloors :=
    fun u hu hun => by
      show (replaceChildFloor e g p 0 nd.floor u).childFloors = _
      rw [replaceChildFloor_other _ _ _ _ hu, config_childFloors (hcfg u hun)]
  have tpromp : (t.node p).childFloors = (w.tree.node p).childFloors + nd.floor := by
    show (replaceChildFloor e g p 0 nd.floor p).childFloors = _
    rw [replaceChildFloor_childFloors _ _ _ _ _ (fun _ => Nat.zero_le _), config_childFloors (hcfg p (by omega))]; omega
  have tcounted : ∀ c, c < w.tree.size → countedFloor t.node c = countedFloor w.tree.node c := fun c hc => by
    simp [countedFloor, tstopped c (by omega), tfloor c (by omega)]
  have tund : ∀ a b, b < w.tree.size → under t.node a b = under w.tree.node a b := fun a b hb =>
    under_congr fun c hc => tpar c (by omega)
  have ttot : ∀ x u, total t.node (w.tree.size + 1) (fun v => w.own v x) u
      = total w.tree.node w.tree.size (fun v => w.own v x) u := fun x u =>
    total_addNode tpar (h.spent.noUnknown _ x (Nat.le_refl _))
  refine h.build (t := t) ?_ ?_ ?_ (Nat.le_succ _) ?_ ?_
  · refine
      { pos := Nat.succ_pos _
        order := fun c hc0 hc => ?_
        childFloors := fun u hu => ?_
        childFloorsLe := fun u hu => ?_
        floorLe := fun u hu => ?_
        rootFloor := by rw [tfloor 0 (by omega), tcap 0 (by omega)]; exact h.shape.rootFloor
        fresh := fun u hu => ?_
        stoppedLe := fun u hu hc => ?_
        blank := fun u hu => ?_ }
    · have hc' : c < w.tree.size + 1 := hc
      by_cases hcn : c = w.tree.size
      · subst hcn; rw [tnew, h1]; exact hp
      · rw [tpar c (by omega)]; exact h.shape.order c hc0 (by omega)
    · have hu' : u < w.tree.size + 1 := hu
      have hk := childSum_addNode (f := w.tree.node) (g := t.node) (p := p) (u := u) (s := countedFloor t.node)
        (t := countedFloor w.tree.node) hn0 tpar
        (by rw [tnew]; exact h1) (fun c hc _ _ => tcounted c hc)
      have hpn : countedFloor t.node w.tree.size = nd.floor := by simp [countedFloor, tnew, h6]
      show _ = childSum t.node (w.tree.size + 1) u (countedFloor t.node)
      rw [hk, hpn]
      by_cases hun : u = w.tree.size
      · subst hun
        have hpu : ¬ (p = w.tree.size) := by omega
        rw [tnew, h3, childSum_none (fun c hc hc0 => by have := h.shape.order c (by omega) hc; omega)]
        simp [hpu]
      · by_cases hup : u = p
        · subst hup; rw [tpromp, h.shape.childFloors u hp]; simp
        · have hpu : ¬ (p = u) := fun hh => hup hh.symm
          rw [tprom u hup hun, h.shape.childFloors u (by omega)]; simp [hpu]
    · have hu' : u < w.tree.size + 1 := hu
      by_cases hun : u = w.tree.size
      · subst hun; rw [tnew, h3]; exact Nat.zero_le _
      · rw [tfloor u hun]
        by_cases hup : u = p
        · subst hup; rw [tpromp]; exact hle
        · rw [tprom u hup hun]; exact h.shape.childFloorsLe u (by omega)
    · have hu' : u < w.tree.size + 1 := hu
      by_cases hun : u = w.tree.size
      · subst hun; rw [tnew]; exact h2
      · rw [tfloor u hun, tcap u hun]; exact h.shape.floorLe u (by omega)
    · have hu' : u < w.tree.size + 1 := hu
      by_cases hun : u = w.tree.size
      · subst hun; rw [tnew, h5]; exact Nat.le_refl _
      · rcases replaceChildFloor_epoch e g p 0 nd.floor u with h7 | h7
        · show (replaceChildFloor e g p 0 nd.floor u).epoch ≤ e
          rw [h7]
          rcases hw.epoch u with h8 | h8
          · rw [h8, f1old u hun]; exact h.shape.fresh u (by omega)
          · omega
        · show (replaceChildFloor e g p 0 nd.floor u).epoch ≤ e
          omega
    · have hu' : u < w.tree.size + 1 := hu
      by_cases hun : u = w.tree.size
      · subst hun; rw [tnew, h6] at hc; cases hc
      · exact h.shape.stoppedLe u (by omega) (by rw [← tstopped u hun]; exact hc)
    · have hu' : w.tree.size + 1 ≤ u := hu
      show replaceChildFloor e g p 0 nd.floor u = blank
      rw [replaceChildFloor_other _ _ _ _ (by omega)]; exact hgbig u (by omega)
  · refine { consistent := hb2, belowStopped := fun c d x hd hu hc hx => ?_, noFuture := h.spent.noFuture,
             noUnknown := fun v x hv => h.spent.noUnknown v x (Nat.le_of_succ_le hv) }
    have hd' : d < w.tree.size + 1 := hd
    by_cases hdn : d = w.tree.size
    · subst hdn; exact h.spent.noUnknown _ x (Nat.le_refl _)
    · have hcd := under_le hu
      rw [tund c d (by omega)] at hu
      rw [tstopped c (by omega)] at hc
      exact h.spent.belowStopped c d x (by omega) hu hc hx
  · exact h.money.frame rfl rfl rfl rfl rfl (Nat.le_succ _) (ttot e 0)
  · intro u hu
    have hu' : u < w.tree.size + 1 := hu
    have huse : use t.node e u = use g e u := use_replaceChildFloor e g p 0 nd.floor u
    rw [huse]
    by_cases hun : u = w.tree.size
    · subst hun; left
      rw [use_fresh (by rw [hgn]; exact h5), hgn, h4]; exact Nat.zero_le _
    · have hb := (charge_bounds hg u).2.1
      rw [use_congr (f1old u hun), f1old u hun] at hb
      rw [tcap u hun]
      rcases hb with h7 | h7
      · left; omega
      · right; exact h7
  · intro u x hu _
    have hu' : u < w.tree.size + 1 := hu
    show total t.node (w.tree.size + 1) (fun v => w.own v x) u ≤ _
    rw [ttot]
    by_cases hun : u = w.tree.size
    · subst hun
      have : total w.tree.node w.tree.size (fun v => w.own v x) w.tree.size = 0 := by
        apply sum_eq_zero
        intro v hv
        cases hh : under w.tree.node w.tree.size v with
        | false => simp
        | true => have := under_le hh; omega
      rw [this]; exact Nat.zero_le _
    · exact h.past u x (by omega)

end Leash
