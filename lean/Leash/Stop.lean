import Leash.Floors

/-!
# Stopping a node

It always works, cannot be undone, and changes nothing for nodes outside the branch.
-/

namespace Leash

theorem sum_tail {n m : Nat} {f : Nat → Nat} (hnm : n ≤ m) (h : ∀ i, n ≤ i → i < m → f i = 0) :
    sum m f = sum n f := by
  induction m with
  | zero => have : n = 0 := by omega
            subst this; rfl
  | succ m ih =>
    by_cases hm : n = m + 1
    · subst hm; rfl
    · rw [sum_succ, ih (by omega) (fun i h1 h2 => h i h1 (by omega)), h m (by omega) (by omega)]; omega

/-! ### It always works -/

/-- **The stop secret always works.** No budget, no expiry, no other node and no lack of money can prevent
it. It also works if the node is stopped already, and then changes nothing. -/
theorem stop_secret_always_works {w : State} {now v : Nat} (ht : w.time ≤ now) (hv : v < w.tree.size) :
    ∃ w', w.next now (.stopWithSecret v) = some w' ∧ (w'.tree.node v).stopped = true := by
  unfold State.next
  simp only [ht, ite_true, Tree.step, hv]
  exact ⟨_, rfl, doStop_stopped_self _ _ _⟩

/-- An active ancestor can always stop a node, and the root can do so at any time. Nobody can prevent it by stopping the node
first, so a list of such requests never fails because of one of them. -/
theorem ancestors_can_stop {w : State} {now s v : Nat} (ht : w.time ≤ now) (hv : v < w.tree.size)
    (hs : under w.tree.node s v = true) (ha : s = 0 ∨ w.tree.active now s = true) :
    ∃ w', w.next now (.stopNode s v) = some w' ∧ (w'.tree.node v).stopped = true := by
  have hsp : w.tree.mayAct now s = true := by
    unfold Tree.mayAct; rcases ha with h | h <;> simp [h]
  unfold State.next
  simp only [ht, ite_true, Tree.step, hv, hs, hsp, and_self]
  exact ⟨_, rfl, doStop_stopped_self _ _ _⟩

/-! ### It cannot be undone -/

theorem not_active_of_stopped {t : Tree} {now v x : Nat} (ho : Ordered t.node t.size) (hx : x < t.size)
    (hc : (t.node v).stopped = true) (hu : under t.node v x = true) : t.active now x = false := by
  cases h : t.active now x with
  | false => rfl
  | true => rw [active_notStopped ho hx h hu] at hc; cases hc

/-- One accepted request adds nothing below a stopped node: no new node and no new spending. -/
theorem below_stopped_step {w w' : State} (hw : Reachable w) {now v : Nat} {op : Op}
    (h : w.next now op = some w') (hv : v < w.tree.size) (hc : (w.tree.node v).stopped = true) {y : Nat}
    (hy : y < w'.tree.size) (hu : under w'.tree.node v y = true) :
    y < w.tree.size ∧ under w.tree.node v y = true ∧ ∀ e, w'.own y e ≤ w.own y e := by
  obtain ⟨_, t, hs, rfl⟩ := next_some h
  have ho := (hw.inv (Nat.le_refl _)).shape.order
  have hold : ∀ y, y < w.tree.size → under t.node v y = under w.tree.node v y := fun y hy =>
    under_congr fun c hc' => (step_links hs (by omega)).1
  have hlt : y < w.tree.size := by
    refine Classical.byContradiction fun hge => ?_
    cases op with
    | addNode s p c f x cl =>
      obtain ⟨hcond, g, _, ht⟩ := addNode_some hs
      have hy' : y < w.tree.size + 1 := by subst ht; exact hy
      have : y = w.tree.size := by omega
      subst this
      have hpar : (t.node w.tree.size).parent = p := by rw [addNode_new hs]; rfl
      change under t.node v w.tree.size = true at hu
      rw [under_step v (by omega) (by rw [hpar]; exact hcond.1), hpar, hold p hcond.1] at hu
      have hne : ¬ v = w.tree.size := by omega
      simp [hne] at hu
      have := not_active_of_stopped (now := now) ho hcond.1 hc hu
      rw [hcond.2.2.2.1] at this; cases this
    | deposit a => simp only [Tree.step] at hs; cases hs; exact hge hy
    | withdraw a => simp only [Tree.step] at hs; split at hs <;> cases hs; exact hge hy
    | setLimits s x c f z =>
      by_cases h0 : x = 0
      · subst h0; obtain ⟨_, _, _, ht⟩ := setLimits_root_some hs; subst ht; exact hge hy
      · obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 hs; subst ht; exact hge hy
    | setAuthority s x cl => obtain ⟨_, _, _, _, ht⟩ := (step_flag_some hs).1 _ _ _ rfl; subst ht; exact hge hy
    | restrictPayees s x on => obtain ⟨_, _, _, ht⟩ := (step_flag_some hs).2.1 _ _ _ rfl; subst ht; exact hge hy
    | allowPayee s x m ok => obtain ⟨_, _, _, ht⟩ := (step_flag_some hs).2.2 _ _ _ _ rfl; subst ht; exact hge hy
    | stopNode s x => obtain ⟨_, ht⟩ := step_stopNode_some hs; subst ht; exact hge hy
    | stopWithSecret x => obtain ⟨_, ht⟩ := step_stopWithSecret_some hs; subst ht; exact hge hy
    | pay x m a =>
      have h1 := (spend_rest hs).1
      have hy' : y < t.size := hy
      omega
    | reserve x m a expiry one =>
      obtain ⟨t1, h1, ht⟩ := step_reserve_some hs
      have h2 := (spend_rest h1).1
      have hy' : y < t.size := hy
      subst ht
      have hy2 : y < t1.size := hy'
      omega
    | claim i q => obtain ⟨_, ht⟩ := step_claim_some hs; subst ht; exact hge hy
    | release i ok => obtain ⟨_, ht⟩ := step_release_some hs; subst ht; exact hge hy
  have hu' : under w.tree.node v y = true := by rw [← hold y hlt]; exact hu
  refine ⟨hlt, hu', fun e => ?_⟩
  have hbelow := not_active_of_stopped (now := now) ho hlt hc hu'
  have spendcase : ∀ {x m a t1}, w.tree.spend now x m a = some t1 →
      addAt w.own x (w.tree.epochAt now) a y e ≤ w.own y e := by
    intro x m a t1 h1
    have hal := (spend_some h1).1.2.2.2.1
    have hyx : y ≠ x := by intro hh; subst hh; rw [hal] at hbelow; cases hbelow
    simp [addAt, hyx]
  show w.ownAfter (w.tree.epochAt now) op y e ≤ w.own y e
  cases op with
  | pay x m a => exact spendcase hs
  | reserve x m a expiry one => obtain ⟨t1, h1, _⟩ := step_reserve_some hs; exact spendcase h1
  | release i ok => exact subAt_le _ _ _ _ _ _
  | deposit _ | withdraw _ | addNode _ _ _ _ _ _ | setLimits _ _ _ _ _ | setAuthority _ _ _ | restrictPayees _ _ _
  | allowPayee _ _ _ _ | stopNode _ _ | stopWithSecret _ | claim _ _ => exact Nat.le_refl _

/-- **Stopping is final.** Once `v` is stopped, no later sequence of requests, signed with any keys whatsoever,
adds a node below it or commits one more unit from below it. -/
theorem stop_is_final {w w' : State} (hw : Reachable w) {ops : List (Nat × Op)} (hr : Run w ops w')
    {v : Nat} (hv : v < w.tree.size) (hc : (w.tree.node v).stopped = true) :
    ∀ y, y < w'.tree.size → under w'.tree.node v y = true →
      y < w.tree.size ∧ under w.tree.node v y = true ∧ ∀ e, w'.own y e ≤ w.own y e := by
  induction hr with
  | nil => exact fun y hy hu => ⟨hy, hu, fun _ => Nat.le_refl _⟩
  | @cons w w1 w2 now op rest hn _ ih =>
    intro y hy hu
    have hw1 : Reachable w1 := hw.run (.cons hn (.nil _))
    obtain ⟨_, t, hs, hw1eq⟩ := next_some hn
    have hsz : w.tree.size ≤ w1.tree.size := by rw [hw1eq]; exact (step_settings hs).2.2.2
    have hc1 : (w1.tree.node v).stopped = true := by rw [hw1eq]; exact (step_links hs hv).2.2 hc
    obtain ⟨h1, h2, h3⟩ := ih hw1 (by omega) hc1 y hy hu
    obtain ⟨h4, h5, h6⟩ := below_stopped_step hw hn hv hc h1 h2
    exact ⟨h4, h5, fun e => Nat.le_trans (h3 e) (h6 e)⟩

/-- After a node is stopped, the total of its branch can only go down, when money that nobody collected is given back. -/
theorem stopped_total {w w' : State} (hw : Reachable w) {ops : List (Nat × Op)} (hr : Run w ops w')
    {v : Nat} (hv : v < w.tree.size) (hc : (w.tree.node v).stopped = true) (e : Nat) :
    w'.total v e ≤ w.total v e := by
  have hf := stop_is_final hw hr hv hc
  have hsz := run_size hr
  unfold State.total Leash.total
  have h1 : sum w'.tree.size (fun y => if under w'.tree.node v y then w'.own y e else 0)
      ≤ sum w'.tree.size (fun y => if y < w.tree.size then
          (if under w.tree.node v y then w.own y e else 0) else 0) := by
    apply sum_le
    intro y hy
    cases hu : under w'.tree.node v y with
    | false => simp
    | true =>
      obtain ⟨h1, h2, h3⟩ := hf y hy hu
      simp [h1, h2, h3 e]
  refine Nat.le_trans h1 ?_
  rw [sum_tail hsz (fun i hi _ => by simp [Nat.not_lt.2 hi])]
  exact Nat.le_of_eq (sum_congr fun i hi => by simp [hi])

/-! ### Nothing changes for others -/

theorem spendable_mono {limit e : Nat} {f g : Nat → Node} {v : Nat}
    (h : ∀ c, c ≤ v → (g c).parent = (f c).parent ∧ (g c).cap = (f c).cap ∧ (g c).floor = (f c).floor
      ∧ use g e c ≤ use f e c) : spendable limit e f v ≤ spendable limit e g v := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    obtain ⟨h1, h2, h3, h4⟩ := h v (Nat.le_refl v)
    rw [spendable_eq limit e f v, spendable_eq limit e g v, h1, h2, h3]
    by_cases h0 : v = 0
    · simp only [h0, ite_true] at h4 ⊢; omega
    · by_cases hp : (f v).parent < v
      · simp only [h0, hp, ite_true, ite_false]
        have := ih _ hp (fun c hc => h c (by omega))
        omega
      · simp [h0, hp]

theorem use_doStop_later {t : Tree} {n e e' : Nat} {stoppedAt : Nat → Nat} (hs : Shape t.node n e stoppedAt)
    {v c : Nat} (hcn : c < n) (hle : e ≤ e') : use (t.doStop e v).node e' c ≤ use t.node e' c := by
  by_cases heq : e = e'
  · subst heq; exact Nat.le_of_eq (use_doStop _ _ _ _)
  · have h1 : (t.node c).epoch ≠ e' := by have := hs.fresh c hcn; omega
    have h2 : ((t.doStop e v).node c).epoch ≠ e' := by
      rcases doStop_epoch t e v c with h | h
      · rw [h]; exact h1
      · omega
    rw [use_stale h1, use_stale h2]
    by_cases hc : v ≠ 0 ∧ c = (t.node v).parent
    · obtain ⟨h0, hcp⟩ := hc
      subst hcp
      cases hstop : (t.node v).stopped with
      | true => rw [doStop_of_stopped hstop]; exact Nat.le_refl _
      | false => ?_
      by_cases hpv : (t.node v).parent = v
      · rw [doStop_node _ _ hstop]
        simp only [hpv, h0, ite_true, ite_false]
        rw [replaceChildFloor_childFloors _ _ _ _ _ (fun h => by omega)]; omega
      · rw [doStop_childFloors_parent _ _ hstop h0 hpv]; omega
    · rw [doStop_childFloors_other]
      · exact Nat.le_refl _
      · by_cases h0 : v = 0
        · exact Or.inl h0
        · exact Or.inr fun hh => hc ⟨h0, hh⟩

/-- The state right after a node was stopped, in either of the two ways. -/
theorem stopped_state {w w1 : State} {now v : Nat}
    (h : (∃ s, w.next now (.stopNode s v) = some w1) ∨ w.next now (.stopWithSecret v) = some w1) :
    w.time ≤ now ∧ v < w.tree.size ∧ w1.tree = w.tree.doStop (w.tree.epochAt now) v ∧ w1.own = w.own
      ∧ w1.balance = w.balance ∧ w1.time = now := by
  rcases h with ⟨s, h⟩ | h
  · obtain ⟨ht, t, hs, rfl⟩ := next_some h
    obtain ⟨hc, ht2⟩ := step_stopNode_some hs
    exact ⟨ht, hc.1, ht2, rfl, rfl, rfl⟩
  · obtain ⟨ht, t, hs, rfl⟩ := next_some h
    obtain ⟨hc, ht2⟩ := step_stopWithSecret_some hs
    exact ⟨ht, hc, ht2, rfl, rfl, rfl⟩

theorem doStop_active {t : Tree} {e v u now : Nat} (hu : under t.node v u = false) :
    (t.doStop e v).active now u = t.active now u :=
  pathAll_congr (fun c _ => doStop_parent t e v c) fun x hx => by
    have hxv : x ≠ v := by intro hh; subst hh; rw [hx] at hu; cases hu
    simp [doStop_stopped_other t e hxv, (doStop_rest t e v x).1]

theorem doStop_payeeAllowed {t : Tree} {e v u m : Nat} : (t.doStop e v).payeeAllowed u m = t.payeeAllowed u m :=
  pathAll_congr (fun c _ => doStop_parent t e v c) fun x _ => by
    have : (t.doStop e v).allowed = t.allowed := rfl
    simp [(doStop_rest t e v x).2.1, this]

/-- **Stopping a node takes nothing from others.** Any payment that a node outside the branch could have made
otherwise, now or at any later time, it can still make afterwards. -/
theorem stop_affects_no_others {w w1 : State} (hw : Reachable w) {now v : Nat}
    (h : (∃ s, w.next now (.stopNode s v) = some w1) ∨ w.next now (.stopWithSecret v) = some w1)
    {u : Nat} (hu : under w.tree.node v u = false) {later payee a : Nat} (hl : now ≤ later)
    (hp : ∃ w2, w.next later (.pay u payee a) = some w2) :
    ∃ w2, w1.next later (.pay u payee a) = some w2 := by
  have hw1 : Reachable w1 := by
    rcases h with ⟨s, h⟩ | h <;> exact hw.run (.cons h (.nil _))
  obtain ⟨ht, hv, htree, _, _, htime⟩ := stopped_state h
  have hi := hw.inv (e := w.tree.epochAt now) (epochAt_mono ht)
  obtain ⟨p1, p2, p3, p4, p5, p6⟩ := (pay_iff hw (Nat.le_trans ht hl)).1 hp
  refine (pay_iff hw1 (by rw [htime]; exact hl)).2 ?_
  rw [htree]
  refine ⟨p1, p2, p3, ?_, ?_, ?_⟩
  · rw [doStop_active hu]; exact p4
  · rw [doStop_payeeAllowed]; exact p5
  · refine Nat.le_trans p6 (spendable_mono fun c hc => ?_)
    refine ⟨doStop_parent _ _ _ _, doStop_cap _ _ _ _, doStop_floor _ _ _ _, ?_⟩
    exact use_doStop_later hi.shape (by omega) (epochAt_mono hl)

/-- Within the same epoch nothing changes for the others at all: they can use the budget of the stopped node only
from the next epoch on, so nobody can stop a node to spend more in this epoch. -/
theorem stop_frees_nothing_this_epoch {w w1 : State} (hw : Reachable w) {now v : Nat}
    (h : (∃ s, w.next now (.stopNode s v) = some w1) ∨ w.next now (.stopWithSecret v) = some w1)
    {u : Nat} (hu : under w.tree.node v u = false) {later payee a : Nat} (hl : now ≤ later)
    (he : w.tree.epochAt later = w.tree.epochAt now) :
    (∃ w2, w1.next later (.pay u payee a) = some w2) ↔ ∃ w2, w.next later (.pay u payee a) = some w2 := by
  refine ⟨fun hp => ?_, stop_affects_no_others hw h hu hl⟩
  have hw1 : Reachable w1 := by
    rcases h with ⟨s, h⟩ | h <;> exact hw.run (.cons h (.nil _))
  obtain ⟨ht, hv, htree, _, _, htime⟩ := stopped_state h
  have p := (pay_iff hw1 (by rw [htime]; exact hl)).1 hp
  rw [htree] at p
  obtain ⟨p1, p2, p3, p4, p5, p6⟩ := p
  refine (pay_iff hw (Nat.le_trans ht hl)).2 ⟨p1, p2, p3, ?_, ?_, ?_⟩
  · rw [← doStop_active (e := w.tree.epochAt now) hu]; exact p4
  · rw [← doStop_payeeAllowed (e := w.tree.epochAt now) (v := v)]; exact p5
  · have hse : (w.tree.doStop (w.tree.epochAt now) v).epochAt later = w.tree.epochAt now := he
    rw [hse] at p6
    rw [he]
    refine Nat.le_trans p6 (spendable_mono fun c _ => ?_)
    exact ⟨(doStop_parent _ _ _ _).symm, (doStop_cap _ _ _ _).symm, (doStop_floor _ _ _ _).symm,
      Nat.le_of_eq (use_doStop _ _ _ _).symm⟩

/-- **The stop secret can only stop.** Using it moves no money, commits none, changes no reservation and no
limit, and makes no node active again. If it is stolen, work can be interrupted, but no money can be lost. -/
theorem stop_secret_only_stops {w w1 : State} {now v : Nat} (h : w.next now (.stopWithSecret v) = some w1) :
    w1.own = w.own ∧ w1.balance = w.balance ∧ w1.tree.free = w.tree.free ∧ w1.tree.reservationCount = w.tree.reservationCount
      ∧ w1.tree.reservation = w.tree.reservation
      ∧ (∀ u, (w1.tree.node u).cap = (w.tree.node u).cap ∧ (w1.tree.node u).floor = (w.tree.node u).floor)
      ∧ (∀ u, w1.tree.active now u = true → w.tree.active now u = true) := by
  obtain ⟨_, _, htree, h1, h2, _⟩ := stopped_state (Or.inr h)
  refine ⟨h1, h2, ?_, ?_, ?_, ?_, ?_⟩
  · rw [htree]; rfl
  · rw [htree]; rfl
  · rw [htree]; rfl
  · intro u; rw [htree]; exact ⟨doStop_cap _ _ _ _, doStop_floor _ _ _ _⟩
  · intro u hu
    rw [htree] at hu
    cases hvu : under w.tree.node v u with
    | false => rw [← doStop_active (e := w.tree.epochAt now) hvu]; exact hu
    | true =>
      exfalso
      have hvu' : under (w.tree.doStop (w.tree.epochAt now) v).node v u = true := by
        rw [under_congr (fun c _ => doStop_parent _ _ _ c)]; exact hvu
      have key : ∀ (f : Nat → Node) (p : Nat → Bool) (x : Nat), pathAll f p x = true →
          under f v x = true → p v = true := by
        intro f p x
        induction x using Nat.strongRecOn with
        | _ x ih =>
          intro hp hx
          by_cases hxv : v = x
          · subst hxv; exact pathAll_self hp
          · rw [under] at hx
            rw [pathAll] at hp
            by_cases h0 : x = 0
            · simp [h0] at hx; omega
            · by_cases hlt : (f x).parent < x
              · simp [hxv, h0, hlt] at hx
                simp [h0, hlt] at hp
                exact ih _ hlt hp.2 hx
              · simp [hxv, h0, hlt] at hx
      have := key _ _ u hu hvu'
      simp [doStop_stopped_self] at this

end Leash
