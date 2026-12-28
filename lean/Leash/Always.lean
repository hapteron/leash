import Leash.SafetyLimits

/-!
# The invariants hold in every reachable state

Whatever is submitted, by whoever, in whatever order and at whatever times.
-/

namespace Leash

theorem Inv.start (period maxDepth maxTerm cap expiry : Nat) (pqOnly : Bool) (now e : Nat) :
    Inv (State.start period maxDepth maxTerm cap expiry pqOnly now) e := by
  have n0 : (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.node 0
      = { parent := 0, depth := 0, cap := cap, floor := cap, childFloors := 0, used := 0, epoch := 0,
          expiry := expiry, stopped := false, restricted := false, classical := false } := rfl
  have nb : ∀ u, 1 ≤ u → (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.node u = blank := by
    intro u hu
    have : u ≠ 0 := by omega
    simp [State.start, Tree.initial, this]
  have one : ∀ u, u < (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.size → u = 0 := by
    intro u hu
    have : u < 1 := hu
    omega
  have k0 : ∀ s : Nat → Nat, childSum (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.node
      (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.size 0 s = 0 := by
    intro s
    apply sum_eq_zero
    intro c hc
    simp [one c hc]
  have u0 : use (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.node e 0 = 0 := by
    unfold use Node.sync
    rw [n0]; split <;> rfl
  refine
    { shape :=
        { pos := Nat.one_pos
          order := fun c h0 hc => by have := one c hc; omega
          childFloors := fun u hu => by rw [one u hu, k0, n0]
          childFloorsLe := fun u hu => by rw [one u hu, n0]; exact Nat.zero_le _
          floorLe := fun u hu => by rw [one u hu, n0]; exact Nat.le_refl _
          rootFloor := by rw [n0]
          fresh := fun u hu => by rw [one u hu, n0]; exact Nat.zero_le _
          stoppedLe := fun u hu hc => by rw [one u hu, n0] at hc; cases hc
          blank := nb }
      spent :=
        { consistent := fun u hu => by
            rw [one u hu, u0, k0]; rfl
          belowStopped := fun _ _ _ _ _ _ _ => rfl
          noFuture := fun _ _ _ => rfl
          noUnknown := fun _ _ _ => rfl }
      money :=
        { funds := by
            have : total (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.node
                (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.size
                (fun v => (State.start period maxDepth maxTerm cap expiry pqOnly now).own v e) 0 = 0 := by
              apply sum_eq_zero; intro v _; split <;> rfl
            rw [this]
            by_cases h0 : 0 = e <;> simp [Tree.fundsAt, State.start, Tree.initial, h0]
          fundsFresh := Nat.zero_le _
          reservationNode := fun i hi => absurd hi (Nat.not_lt_zero i)
          reservedLe := fun _ _ => Nat.le_refl _
          balance := rfl }
      capped := fun u hu => by rw [one u hu, u0]; exact Nat.zero_le _
      past := fun u x _ => by
        have : total (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.node
            (State.start period maxDepth maxTerm cap expiry pqOnly now).tree.size
            (fun v => (State.start period maxDepth maxTerm cap expiry pqOnly now).own v x) u = 0 := by
          apply sum_eq_zero; intro v _; split <;> rfl
        rw [this]; exact Nat.zero_le _
      peakBlank := fun _ _ _ => rfl }

theorem Inv.step {w : State} {e now : Nat} {op : Op} {t : Tree} (h : Inv w e)
    (he : w.tree.epochAt now = e) (hs : w.tree.step now op = some t) :
    Inv { tree := t, own := w.ownAfter e op, peak := w.peakAfter e t, stoppedAt := w.stoppedAfter e op,
          balance := w.balanceAfter op, time := now } e := by
  cases op with
  | deposit a =>
    simp only [Tree.step, he, Option.some.injEq] at hs
    subst hs; exact h.deposit
  | withdraw a =>
    simp only [Tree.step, he] at hs
    split at hs
    · rename_i ha
      simp only [Option.some.injEq] at hs
      subst hs; exact h.withdraw ha
    · cases hs
  | addNode s p cap floor expiry classical =>
    simp only [Tree.step, he] at hs
    split at hs
    · rename_i hc
      obtain ⟨h1, _, _, h4, h5, h6, _, _⟩ := hc
      split at hs
      · rename_i g hg
        simp only [Option.some.injEq] at hs
        subst hs
        exact h.addNode h1 (fun u hu => active_notStopped h.shape.order h1 h4 hu) h6 rfl h5 rfl rfl rfl rfl hg
      · cases hs
    · cases hs
  | setLimits s v cap floor expiry =>
    simp only [Tree.step, he] at hs
    split at hs
    · rename_i hc
      obtain ⟨h1, _, _, h4, h5, h6⟩ := hc
      split at hs
      · rename_i h0
        subst h0
        split at hs
        · rename_i hfc
          subst hfc
          simp only [Option.some.injEq] at hs
          subst hs; exact h.setLimits_root h5
        · cases hs
      · rename_i h0
        split at hs
        · rename_i h7
          split at hs
          · rename_i g hg
            simp only [Option.some.injEq] at hs
            subst hs
            exact h.setLimits h1 h0 (fun u hu => notStopped_above h.shape.order h1 h4 hu) h5 h6 h7 hg rfl
          · cases hs
        · cases hs
    · cases hs
  | setAuthority s v classical =>
    simp only [Tree.step] at hs
    split at hs
    · rename_i hc
      simp only [Option.some.injEq] at hs
      subst hs
      refine h.flags (al := w.tree.allowed) (fun u => ?_) (fun u hu => ?_)
      · by_cases huv : u = v
        · subst huv; rw [upd_same]; simp
        · rw [upd_other _ _ huv]; simp
      · rw [upd_other _ _ (by omega)]; exact h.shape.blank u hu
    · cases hs
  | restrictPayees s v on =>
    simp only [Tree.step] at hs
    split at hs
    · rename_i hc
      simp only [Option.some.injEq] at hs
      subst hs
      refine h.flags (al := w.tree.allowed) (fun u => ?_) (fun u hu => ?_)
      · by_cases huv : u = v
        · subst huv; rw [upd_same]; simp
        · rw [upd_other _ _ huv]; simp
      · rw [upd_other _ _ (by omega)]; exact h.shape.blank u hu
    · cases hs
  | allowPayee s v payee ok =>
    simp only [Tree.step] at hs
    split at hs
    · simp only [Option.some.injEq] at hs
      subst hs
      exact h.flags (f := w.tree.node) (fun u => by simp) h.shape.blank
    · cases hs
  | stopNode s v =>
    simp only [Tree.step, he] at hs
    split at hs
    · rename_i hc
      simp only [Option.some.injEq] at hs
      subst hs; exact h.stopNode hc.1 hc.2.2.2
    · cases hs
  | stopWithSecret v =>
    simp only [Tree.step, he] at hs
    split at hs
    · rename_i hc
      simp only [Option.some.injEq] at hs
      subst hs; exact h.stopNode hc.1 hc.2
    · cases hs
  | pay v payee a =>
    simp only [Tree.step] at hs
    obtain ⟨⟨h1, _, h3, h4, _⟩, f, hf, ht⟩ := spend_some hs
    rw [he] at hf ht
    subst ht
    exact h.pay h1 h3 (fun u hu => active_notStopped h.shape.order h1 h4 hu) hf
  | reserve v payee a expiry =>
    simp only [Tree.step] at hs
    split at hs
    · split at hs
      · rename_i t' ht'
        obtain ⟨⟨h1, _, h3, h4, _⟩, f, hf, ht⟩ := spend_some ht'
        rw [he] at hf ht
        simp only [Option.some.injEq] at hs
        subst hs; subst ht
        simp only [he]
        exact h.reserve h1 h3 (fun u hu => active_notStopped h.shape.order h1 h4 hu) hf
      · cases hs
    · cases hs
  | claim i q =>
    simp only [Tree.step] at hs
    split at hs
    · rename_i hc
      simp only [Option.some.injEq] at hs
      subst hs; exact h.claim hc.1 hc.2.2
    · cases hs
  | release i agreed =>
    simp only [Tree.step, he] at hs
    split at hs
    · rename_i hc
      simp only [Option.some.injEq] at hs
      subst hs; exact h.release hc.1 hc.2.1
    · cases hs

/-- The fixed settings of a tree never change. -/
theorem step_settings {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') :
    t'.period = t.period ∧ t'.maxDepth = t.maxDepth ∧ t'.pqOnly = t.pqOnly ∧ t.size ≤ t'.size := by
  cases op <;> simp only [Tree.step] at h
  case deposit => cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case withdraw => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case addNode =>
    split at h
    · split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_succ _⟩
    · cases h
  case setLimits =>
    split at h
    · split at h
      · split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
      · split at h
        · split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
        · cases h
    · cases h
  case setAuthority => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case restrictPayees => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case allowPayee => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case stopNode => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case stopWithSecret => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case pay =>
    obtain ⟨_, f, _, ht⟩ := spend_some h
    subst ht; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case reserve =>
    split at h
    · split at h
      · rename_i t1 ht1
        obtain ⟨_, f, _, ht⟩ := spend_some ht1
        cases h; subst ht; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
      · cases h
    · cases h
  case claim => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩
  case release => split at h <;> cases h; exact ⟨rfl, rfl, rfl, Nat.le_refl _⟩

/-- Unfolding one accepted request. -/
theorem next_some {w w' : State} {now : Nat} {op : Op} (h : w.next now op = some w') :
    w.time ≤ now ∧ ∃ t, w.tree.step now op = some t ∧
      w' = { tree := t, own := w.ownAfter (w.tree.epochAt now) op,
             peak := w.peakAfter (w.tree.epochAt now) t, stoppedAt := w.stoppedAfter (w.tree.epochAt now) op,
             balance := w.balanceAfter op, time := now } := by
  unfold State.next at h
  split at h
  · rename_i ht
    split at h
    · rename_i t hs
      cases h; exact ⟨ht, t, hs, rfl⟩
    · cases h
  · cases h

theorem epochAt_mono {t : Tree} {a b : Nat} (h : a ≤ b) : t.epochAt a ≤ t.epochAt b :=
  Nat.div_le_div_right h

theorem Inv.next {w w' : State} {now : Nat} {op : Op} (h : Inv w w.epoch)
    (hn : w.next now op = some w') : Inv w' w'.epoch := by
  obtain ⟨ht, t, hs, rfl⟩ := next_some hn
  have h1 := (h.laterEpoch (epochAt_mono ht)).step rfl hs
  have h2 : ∀ w2 : State, w2.tree = t → w2.time = now → w2.epoch = w.tree.epochAt now := by
    intro w2 ha hb
    simp [State.epoch, Tree.epochAt, ha, hb, (step_settings hs).1]
  rw [h2 _ rfl rfl]; exact h1

theorem Inv.run {w w' : State} {ops : List (Nat × Op)} (h : Inv w w.epoch) (hr : Run w ops w') :
    Inv w' w'.epoch := by
  induction hr with
  | nil => exact h
  | cons hn _ ih => exact ih (h.next hn)

/-- **Every reachable state satisfies every invariant**, now and in every later epoch. -/
theorem Reachable.inv {w : State} (h : Reachable w) {e : Nat} (he : w.epoch ≤ e) : Inv w e := by
  obtain ⟨p, d, m, c, x, q, now, ops, hr⟩ := h
  exact ((Inv.start p d m c x q now _).run hr).laterEpoch he

theorem Run.trans {a b c : State} {xs ys : List (Nat × Op)} (h1 : Run a xs b) (h2 : Run b ys c) :
    Run a (xs ++ ys) c := by
  induction h1 with
  | nil => exact h2
  | cons hn _ ih => exact .cons hn (ih h2)

theorem Reachable.run {w w' : State} {ops : List (Nat × Op)} (h : Reachable w) (hr : Run w ops w') :
    Reachable w' := by
  obtain ⟨p, d, m, c, x, q, now, ops0, hr0⟩ := h
  exact ⟨p, d, m, c, x, q, now, ops0 ++ ops, hr0.trans hr⟩

end Leash
