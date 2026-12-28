import Leash.Ledger

/-!
# Elementary moves

Each request is a combination of a few edits to the tree. This file shows what every edit does to
the facts in `Shape` and `Spent`; `Safety.lean` then puts the pieces together, one request at a time.
-/

namespace Leash

variable {f g : Nat → Node} {n e : Nat} {stoppedAt : Nat → Nat}

theorem use_stale {u : Nat} (h : (f u).epoch ≠ e) : use f e u = (f u).childFloors := by
  simp [use, Node.sync_stale h]

theorem use_fresh {u : Nat} (h : (f u).epoch = e) : use f e u = (f u).used := by
  simp [use, Node.sync_of_epoch h]

theorem use_congr {u : Nat} (h : g u = f u) : use g e u = use f e u := by simp [use, h]

theorem not_stoppedBefore_of_not_stopped {u : Nat} (h : (f u).stopped = false) : stoppedBefore f stoppedAt e u = false := by
  simp [stoppedBefore, h]

theorem Ordered.congr (h : Ordered f n) (hp : ∀ c, (g c).parent = (f c).parent) : Ordered g n := by
  intro c h0 hc; rw [hp c]; exact h c h0 hc

/-- Totals only depend on the parent links and on what was committed. -/
theorem total_congr {own own' : Nat → Nat} {u : Nat} (hp : ∀ c, c < n → (g c).parent = (f c).parent)
    (ho : ∀ v, v < n → own' v = own v) : total g n own' u = total f n own u := by
  apply sum_congr
  intro v hv
  rw [under_congr (fun c hc => hp c (by omega)), ho v hv]

theorem total_mono {own own' : Nat → Nat} {u : Nat} (h : ∀ v, v < n → own' v ≤ own v) :
    total f n own' u ≤ total f n own u := by
  apply sum_le
  intro v hv
  cases under f u v <;> simp [h v hv]

/-- Raising one entry of the ledger raises exactly the totals above it. -/
theorem total_add {own own' : Nat → Nat} {u v a : Nat} (hv : v < n) (hva : own' v = own v + a)
    (ho : ∀ c, c < n → c ≠ v → own' c = own c) :
    total f n own' u = total f n own u + (if under f u v then a else 0) := by
  have := sum_change (f := fun c => if under f u c then own' c else 0)
    (g := fun c => if under f u c then own c else 0) hv
    (by intro c hc hcv; simp [ho c hc hcv])
  unfold total
  by_cases hu : under f u v = true
  · simp [hu, hva] at this ⊢; omega
  · simp [hu] at this ⊢; omega

/-- The walks keep the shape: they only move counters, and only into epoch `e`. -/
theorem Walked.shape {f' : Nat → Node} {v : Nat} (hw : Walked e f f' v) (hv : v < n)
    (h : Shape f n e stoppedAt) : Shape f' n e stoppedAt where
  pos := h.pos
  order := h.order.congr fun c => config_parent (hw.config c)
  childFloors u hu := by
    rw [config_childFloors (hw.config u), h.childFloors u hu]
    exact (childSum_congr (fun c _ _ => config_parent (hw.config c)) (fun c _ _ _ => by
      simp [countedFloor, config_stopped (hw.config c), config_floor (hw.config c)])).symm
  childFloorsLe u hu := by
    rw [config_childFloors (hw.config u), config_floor (hw.config u)]; exact h.childFloorsLe u hu
  floorLe u hu := by
    rw [config_floor (hw.config u), config_cap (hw.config u)]; exact h.floorLe u hu
  rootFloor := by rw [config_floor (hw.config 0), config_cap (hw.config 0)]; exact h.rootFloor
  fresh u hu := by
    rcases hw.epoch u with h1 | h1
    · rw [h1]; exact h.fresh u hu
    · omega
  stoppedLe u hu hc := h.stoppedLe u hu (by rw [← config_stopped (hw.config u)]; exact hc)
  blank u hu := by
    rw [hw.other u]
    · exact h.blank u hu
    · cases hh : under f u v with
      | false => rfl
      | true => have := under_le hh; omega

theorem Walked.under {f' : Nat → Node} {v : Nat} (hw : Walked e f f' v) (a b : Nat) :
    under f' a b = under f a b := under_congr fun c _ => config_parent (hw.config c)

theorem Walked.belowStopped {f' : Nat → Node} {v : Nat} {own : Nat → Nat → Nat} (hw : Walked e f f' v)
    (h : ∀ c v x, v < n → Leash.under f c v = true → (f c).stopped = true → stoppedAt c < x → own v x = 0) :
    ∀ c v x, v < n → Leash.under f' c v = true → (f' c).stopped = true → stoppedAt c < x → own v x = 0 := by
  intro c v x hv hu hc hx
  rw [hw.under] at hu
  rw [config_stopped (hw.config c)] at hc
  exact h c v x hv hu hc hx

/-! ### Replacing a floor -/

/-- The floor of a node that is not stopped is a part of the child floors of its parent. -/
theorem Shape.floor_counted {f : Nat → Node} {n e : Nat} {stoppedAt : Nat → Nat} (h : Shape f n e stoppedAt) {v : Nat}
    (hv : v < n) (h0 : v ≠ 0) (hs : (f v).stopped = false) : (f v).floor ≤ (f (f v).parent).childFloors := by
  have hlt := h.order v (by omega) hv
  have e1 : countedFloor f v = (f v).floor := by simp [countedFloor, hs]
  rw [h.childFloors _ (by omega)]
  have := le_sum (fun c => if c ≠ 0 ∧ (f c).parent = (f v).parent then countedFloor f c else 0) hv
  simp only [e1] at this
  simpa [childSum, h0] using this

theorem replaceChildFloor_other (e : Nat) (f : Nat → Node) {p u : Nat} (old new : Nat) (h : u ≠ p) :
    replaceChildFloor e f p old new u = f u := by
  unfold replaceChildFloor; split
  · rfl
  · exact upd_other _ _ h

theorem use_replaceChildFloor (e : Nat) (f : Nat → Node) (p old new u : Nat) :
    use (replaceChildFloor e f p old new) e u = use f e u := by
  by_cases h : u = p
  · subst h
    by_cases hn : old = new
    · simp [replaceChildFloor, hn]
    · have h1 : (replaceChildFloor e f u old new u).epoch = e := by simp [replaceChildFloor, hn]
      rw [use_fresh h1]
      simp [replaceChildFloor, hn, use]
  · exact use_congr (replaceChildFloor_other e f old new h)

theorem replaceChildFloor_childFloors (e : Nat) (f : Nat → Node) (p old new : Nat)
    (h : old = new → old ≤ (f p).childFloors) :
    (replaceChildFloor e f p old new p).childFloors = (f p).childFloors - old + new := by
  by_cases hn : old = new
  · have := h hn
    simp only [replaceChildFloor, hn, ite_true]; omega
  · simp [replaceChildFloor, hn]

section
variable (e : Nat) (f : Nat → Node) (p old new u : Nat)

theorem replaceChildFloor_parent : (replaceChildFloor e f p old new u).parent = (f u).parent := by
  by_cases h : u = p
  · subst h; unfold replaceChildFloor; split <;> simp
  · rw [replaceChildFloor_other e f old new h]

theorem replaceChildFloor_floor : (replaceChildFloor e f p old new u).floor = (f u).floor := by
  by_cases h : u = p
  · subst h; unfold replaceChildFloor; split <;> simp
  · rw [replaceChildFloor_other e f old new h]

theorem replaceChildFloor_cap : (replaceChildFloor e f p old new u).cap = (f u).cap := by
  by_cases h : u = p
  · subst h; unfold replaceChildFloor; split <;> simp
  · rw [replaceChildFloor_other e f old new h]

theorem replaceChildFloor_stopped : (replaceChildFloor e f p old new u).stopped = (f u).stopped := by
  by_cases h : u = p
  · subst h; unfold replaceChildFloor; split <;> simp
  · rw [replaceChildFloor_other e f old new h]

theorem replaceChildFloor_epoch : (replaceChildFloor e f p old new u).epoch = (f u).epoch
    ∨ (replaceChildFloor e f p old new u).epoch = e := by
  by_cases h : u = p
  · subst h; unfold replaceChildFloor; split
    · left; rfl
    · right; simp
  · left; rw [replaceChildFloor_other e f old new h]

theorem replaceChildFloor_rest : (replaceChildFloor e f p old new u).expiry = (f u).expiry
    ∧ (replaceChildFloor e f p old new u).restricted = (f u).restricted
    ∧ (replaceChildFloor e f p old new u).classical = (f u).classical
    ∧ (replaceChildFloor e f p old new u).depth = (f u).depth := by
  by_cases h : u = p
  · subst h; unfold replaceChildFloor; split
    · exact ⟨rfl, rfl, rfl, rfl⟩
    · simp only [upd_same]
      unfold Node.sync; split <;> simp
  · rw [replaceChildFloor_other e f old new h]; exact ⟨rfl, rfl, rfl, rfl⟩

theorem replaceChildFloor_childCost (c : Nat) :
    childCost (replaceChildFloor e f p old new) stoppedAt e c = childCost f stoppedAt e c := by
  simp [childCost, stoppedBefore, Node.cost, replaceChildFloor_stopped, replaceChildFloor_floor, use_replaceChildFloor]
end

/-- Edits that change no counter, no parent link and no cost keep the counters consistent. -/
theorem Consistent.same {own : Nat → Nat} {stoppedAt' : Nat → Nat} {v x y : Nat}
    (hp : ∀ c, (g c).parent = (f c).parent) (hu : ∀ c, use g e c = use f e c)
    (ht : ∀ c, c < n → c ≠ 0 → childCost g stoppedAt' e c = childCost f stoppedAt e c)
    (h : Consistent f n e own stoppedAt v x y) : Consistent g n e own stoppedAt' v x y := by
  intro u hun
  rw [hu u, childSum_congr (fun c _ _ => hp c) (fun c hc h0 _ => ht c hc h0)]
  exact h u hun

theorem Consistent.replaceChildFloor {own : Nat → Nat} {v x y : Nat} (p old new : Nat)
    (h : Consistent f n e own stoppedAt v x y) : Consistent (Leash.replaceChildFloor e f p old new) n e own stoppedAt v x y :=
  h.same (replaceChildFloor_parent e f p old new) (use_replaceChildFloor e f p old new)
    (fun c _ _ => replaceChildFloor_childCost e f p old new c)

/-! ### A later epoch -/

/-- Nothing has to happen for the counters to be consistent when a new epoch starts. -/
theorem Consistent.laterEpoch {own : Nat → Nat → Nat} {e' : Nat} (h : Shape f n e stoppedAt) (hlt : e < e')
    (hown : ∀ v, own v e' = 0) : Consistent f n e' (fun v => own v e') stoppedAt 0 0 0 := by
  intro u hu
  have hs : ∀ c, c < n → use f e' c = (f c).childFloors := fun c hc =>
    use_stale (by have := h.fresh c hc; omega)
  rw [hs u hu, h.childFloors u hu]
  simp only [hown, Nat.zero_add]
  congr 1
  apply childSum_congr (fun _ _ _ => rfl)
  intro c hc _ _
  cases hstop : (f c).stopped with
  | true =>
    have := h.stoppedLe c hc hstop
    have : stoppedBefore f stoppedAt e' c = true := by simp [stoppedBefore, hstop]; omega
    simp [countedFloor, hstop, childCost, this]
  | false =>
    rw [childCost_not_before (not_stoppedBefore_of_not_stopped hstop), hs c hc]
    have := h.childFloorsLe c hc
    simp only [countedFloor, hstop, Node.cost]
    simp
    omega

end Leash
