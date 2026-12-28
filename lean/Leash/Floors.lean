import Leash.Caps

/-!
# Floors

What a node can spend right now, exactly, and why no other node can use up its guaranteed part.
-/

namespace Leash

theorem spendable_eq (limit e : Nat) (f : Nat → Node) (v : Nat) : spendable limit e f v =
    if v = 0 then min (f v).cap limit - use f e v
    else if (f v).parent < v then
      min ((f v).cap - use f e v) (((f v).floor - use f e v) + spendable limit e f (f v).parent)
    else 0 := by
  rw [spendable]; simp [use]

theorem spendable_congr {limit e : Nat} {f g : Nat → Node} {v : Nat} (h : ∀ c, c ≤ v → g c = f c) :
    spendable limit e g v = spendable limit e f v := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    rw [spendable_eq, spendable_eq limit e f v, use_congr (h v (Nat.le_refl v)), h v (Nat.le_refl v)]
    by_cases h0 : v = 0
    · simp [h0]
    · by_cases hp : (f v).parent < v
      · simp only [h0, hp, ite_true, ite_false]
        rw [ih _ hp (fun c hc => h c (by omega))]
      · simp [h0, hp]

/-- **The spendable amount is exact.** The budget accepts a payment of `a` by `v` if and only if `a` is at most the
spendable amount. A program can therefore show what a node can spend, to the last unit. -/
theorem charge_iff {limit e n : Nat} {f : Nat → Node} {v a : Nat} (ho : Ordered f n) (hv : v < n) :
    (∃ g, charge limit e f v a = some g) ↔ a ≤ spendable limit e f v := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [charge_eq, spendable_eq]
    by_cases ha : a = 0
    · subst ha; simp
    · simp only [ha, ite_false]
      by_cases h0 : v = 0
      · simp only [h0, ite_true]
        constructor
        · intro ⟨g, hg⟩
          split at hg
          · split at hg
            · omega
            · cases hg
          · cases hg
        · intro h
          have h1 : use f e 0 + a ≤ (f 0).cap := by omega
          have h2 : use f e 0 + a ≤ limit := by omega
          exact ⟨setUse f e 0 (use f e 0 + a), by simp only [h1, h2, ite_true]⟩
      · have hp := ho v (by omega) hv
        simp only [h0, hp, ite_true, ite_false]
        have ho1 : Ordered (setUse f e v (use f e v + a)) n :=
          ho.congr fun c => config_parent (setUse_config f e v _ c)
        have h1 := ih _ hp (f := setUse f e v (use f e v + a))
          (a := (f v).cost (use f e v + a) - (f v).cost (use f e v)) ho1 (by omega)
        have h2 : spendable limit e (setUse f e v (use f e v + a)) (f v).parent
            = spendable limit e f (f v).parent :=
          spendable_congr fun c hc => setUse_other _ _ _ (by omega)
        rw [h2] at h1
        by_cases hcap : use f e v + a ≤ (f v).cap
        · simp only [hcap, ite_true]
          rw [h1]
          simp only [Node.cost]
          omega
        · simp only [hcap, ite_false]
          constructor
          · intro ⟨g, hg⟩; cases hg
          · intro h; omega

theorem spend_iff {t : Tree} (ho : Ordered t.node t.size) {now v payee a : Nat} :
    (∃ t', t.spend now v payee a = some t') ↔
      v < t.size ∧ 0 < a ∧ a ≤ t.free ∧ t.active now v = true ∧ t.payeeAllowed v payee = true
        ∧ a ≤ spendable (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v := by
  constructor
  · intro ⟨t', h⟩
    obtain ⟨⟨h1, h2, h3, h4, h5⟩, f, hf, _⟩ := spend_some h
    exact ⟨h1, h2, h3, h4, h5, (charge_iff ho h1).1 ⟨f, hf⟩⟩
  · intro ⟨h1, h2, h3, h4, h5, h6⟩
    obtain ⟨g, hg⟩ := (charge_iff ho h1).2 h6
    refine ⟨{ t with node := g, free := t.free - a, funds := t.fundsAt (t.epochAt now),
                     fundsEpoch := t.epochAt now }, ?_⟩
    simp only [Tree.spend, h1, h2, h3, h4, h5, hg, and_self, ite_true]

/-- **When exactly a payment is accepted.** -/
theorem pay_iff {w : State} (hw : Reachable w) {now v payee a : Nat} (ht : w.time ≤ now) :
    (∃ w', w.next now (.pay v payee a) = some w') ↔
      v < w.tree.size ∧ 0 < a ∧ a ≤ w.tree.free ∧ w.tree.active now v = true
        ∧ w.tree.payeeAllowed v payee = true
        ∧ a ≤ spendable (w.tree.fundsAt (w.tree.epochAt now)) (w.tree.epochAt now) w.tree.node v := by
  rw [← spend_iff (hw.inv (Nat.le_refl _)).shape.order]
  constructor
  · intro ⟨w', h⟩
    obtain ⟨_, t, hs, _⟩ := next_some h
    exact ⟨t, hs⟩
  · intro ⟨t', h⟩
    unfold State.next
    simp only [ht, ite_true, Tree.step, h]
    exact ⟨_, rfl⟩

/-! ### The floor -/

theorem floor_le_spendable {limit e : Nat} {f : Nat → Node} {v : Nat} (h0 : v ≠ 0)
    (hp : (f v).parent < v) (hfc : (f v).floor ≤ (f v).cap) :
    (f v).floor - use f e v ≤ spendable limit e f v := by
  rw [spendable_eq]; simp only [h0, hp, ite_true, ite_false]; omega

/-- The money in the contract covers every budget already counted for epoch `e`, unspent floors
included. A deposit that covers the child floors of the root at the start of an epoch makes this true. -/
def State.Funded (w : State) (e : Nat) : Prop := use w.tree.node e 0 ≤ w.tree.fundsAt e

theorem funded_free {w : State} {e v a : Nat} (h : Inv w e) (hf : w.Funded e) (hv : v < w.tree.size)
    (h0 : v ≠ 0) (hstop : ∀ u, under w.tree.node u v = true → (w.tree.node u).stopped = false)
    (hfl : use w.tree.node e v + a ≤ (w.tree.node v).floor) : a ≤ w.tree.free := by
  have hs := h.countersOk
  have hl := not_stopped_not_before (stoppedAt := w.stoppedAt) (e := e) hstop
  have hp := h.shape.order v (by omega) hv
  have h1 := hs.total_le_use hv
  have h2 : total w.tree.node w.tree.size (fun c => w.own c e) v + a ≤ childCost w.tree.node w.stoppedAt e v := by
    rw [childCost_not_before (hl v (under_refl v))]; simp only [Node.cost]; omega
  have h3 := hs.slack_root (by omega) (fun u hu => hl u (under_parent h0 hp hu)) (hs.slack_up hv h0 h2)
  have h4 := h.money.funds
  unfold State.Funded at hf
  omega

/-- **A payment within the floor is always accepted.** While `v` is active and its spending this epoch is within its floor,
the payment is accepted whatever all other nodes have done. -/
theorem floor_pays {w : State} (hw : Reachable w) {now v payee a : Nat} (ht : w.time ≤ now)
    (hv : v < w.tree.size) (h0 : v ≠ 0) (ha : 0 < a) (hal : w.tree.active now v = true)
    (hper : w.tree.payeeAllowed v payee = true) (hf : w.Funded (w.tree.epochAt now))
    (hfl : use w.tree.node (w.tree.epochAt now) v + a ≤ (w.tree.node v).floor) :
    ∃ w', w.next now (.pay v payee a) = some w' := by
  have hi := hw.inv (e := w.tree.epochAt now) (epochAt_mono ht)
  refine (pay_iff hw ht).2 ⟨hv, ha, ?_, hal, hper, ?_⟩
  · exact funded_free hi hf hv h0 (fun u hu => active_notStopped hi.shape.order hv hal hu) hfl
  · have := floor_le_spendable (limit := w.tree.fundsAt (w.tree.epochAt now)) (e := w.tree.epochAt now) h0
      (hi.shape.order v (by omega) hv) (hi.shape.floorLe v hv)
    omega

/-! ### Others cannot use it up -/

/-- Requests that leave the floor of `v` alone, whoever makes them: everything but a withdrawal, changes to `v` or to a node above it,
and what spends the floor or hands it on, at `v` or below it. So payments of the nodes above `v` are included, and whatever other
children of the same parent do with stolen keys. -/
def LeavesFloor (f : Nat → Node) (v : Nat) : Op → Prop
  | .withdraw _ => False
  | .pay s _ _ | .reserve s _ _ _ _ => under f v s = false
  | .addNode _ p _ _ _ _ => under f v p = false
  | .setLimits _ x _ _ _ => under f x v = false ∧ under f v x = false
  | .restrictPayees _ x _ | .allowPayee _ x _ _ | .stopNode _ x | .stopWithSecret x => under f x v = false
  | .setAuthority _ _ _ | .deposit _ | .claim _ _ | .release _ _ => True

/-- Such a request changes no limit and no payee on the path of `v`. -/
theorem leavesFloor_path {t t' : Tree} {now v : Nat} {op : Op} (h : t.step now op = some t') (ho : Ordered t.node t.size)
    (hv : v < t.size) (hf : LeavesFloor t.node v op) {u : Nat} (hu : under t.node u v = true) :
    (t'.node u).floor = (t.node u).floor ∧ (t'.node u).expiry = (t.node u).expiry ∧ (t'.node u).stopped = (t.node u).stopped
      ∧ (t'.node u).restricted = (t.node u).restricted ∧ t'.allowed u = t.allowed u := by
  have hun : u < t.size := Nat.lt_of_le_of_lt (under_le hu) hv
  have hne : ∀ {x}, under t.node x v = false → u ≠ x := by
    intro x hx hh; subst hh; rw [hu] at hx; cases hx
  cases op with
  | deposit a => simp only [Tree.step] at h; cases h; exact ⟨rfl, rfl, rfl, rfl, rfl⟩
  | withdraw a => exact hf.elim
  | addNode s p c fl x cl =>
    have h1 := addNode_old h (show u ≠ t.size by omega)
    obtain ⟨_, g, _, ht⟩ := addNode_some h
    refine ⟨h1.2.2.1, h1.2.2.2.1, h1.2.2.2.2.1, h1.2.2.2.2.2.1, ?_⟩
    subst ht; exact upd_other _ _ (by omega)
  | setLimits s x c fl y =>
    have h1 := setLimits_old h u
    have h2 := h1.2.2.2.2.2 (hne hf.1)
    refine ⟨h2.2.1, h2.2.2, h1.2.1, h1.2.2.1, ?_⟩
    have h0 : x ≠ 0 := by
      intro hh; subst hh; have := hf.1; rw [root_above ho hv] at this; cases this
    obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 h
    subst ht; rfl
  | setAuthority s x cl =>
    obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
    subst ht
    by_cases hux : u = x
    · subst hux; simp
    · simp [upd_other _ _ hux]
  | restrictPayees s x on =>
    obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
    subst ht; simp [upd_other _ _ (hne hf)]
  | allowPayee s x m ok =>
    obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl
    subst ht; exact ⟨rfl, rfl, rfl, rfl, upd_other _ _ (hne hf)⟩
  | stopNode s x =>
    obtain ⟨_, ht⟩ := step_stopNode_some h
    subst ht
    have h1 := doStop_rest t (t.epochAt now) x u
    exact ⟨doStop_floor _ _ _ _, h1.1, doStop_stopped_other _ _ (hne hf), h1.2.1, rfl⟩
  | stopWithSecret x =>
    obtain ⟨_, ht⟩ := step_stopWithSecret_some h
    subst ht
    have h1 := doStop_rest t (t.epochAt now) x u
    exact ⟨doStop_floor _ _ _ _, h1.1, doStop_stopped_other _ _ (hne hf), h1.2.1, rfl⟩
  | pay s m a =>
    have h1 := spend_config h u
    exact ⟨config_floor h1, config_expiry h1, config_stopped h1, config_restricted h1, by rw [(spend_rest h).2.1]⟩
  | reserve s m a expiry one =>
    obtain ⟨t1, h2, ht⟩ := step_reserve_some h
    subst ht
    have h1 := spend_config h2 u
    exact ⟨config_floor h1, config_expiry h1, config_stopped h1, config_restricted h1, by
      show t1.allowed u = t.allowed u; rw [(spend_rest h2).2.1]⟩
  | claim i q => obtain ⟨_, ht⟩ := step_claim_some h; subst ht; exact ⟨rfl, rfl, rfl, rfl, rfl⟩
  | release i ok =>
    have h1 := release_config h u
    obtain ⟨_, ht⟩ := step_release_some h
    refine ⟨config_floor h1, config_expiry h1, config_stopped h1, config_restricted h1, ?_⟩
    subst ht; rfl

/-- It does not raise the counter of `v` either, and cannot use up the money for the child floors. -/
theorem leavesFloor_step {t t' : Tree} {now v : Nat} {op : Op} (h : t.step now op = some t')
    (ho : Ordered t.node t.size) (hv : v < t.size) (hf : LeavesFloor t.node v op) :
    use t'.node (t.epochAt now) v ≤ use t.node (t.epochAt now) v ∧
    (use t.node (t.epochAt now) 0 ≤ t.fundsAt (t.epochAt now) →
      use t'.node (t.epochAt now) 0 ≤ t'.fundsAt (t.epochAt now)) := by
  have hroot := root_above ho hv
  have hne : ∀ {x}, under t.node x v = false → v ≠ x ∧ 0 ≠ x := by
    intro x hx
    refine ⟨fun hh => ?_, fun hh => ?_⟩ <;> subst hh
    · rw [under_refl] at hx; cases hx
    · rw [hroot] at hx; cases hx
  cases op with
  | deposit a =>
    simp only [Tree.step] at h; cases h
    refine ⟨Nat.le_refl _, fun hh => ?_⟩
    simp only [Tree.fundsAt, ite_true] at hh ⊢; omega
  | withdraw a => exact hf.elim
  | addNode s p c fl x cl =>
    obtain ⟨hc, g, hg, ht⟩ := addNode_some h
    subst ht
    have hsz : t.size ≠ 0 := by omega
    have hund : under (upd t.node t.size (t.newNode (t.epochAt now) p c fl x cl)) v p = false := by
      rw [under_congr (f := t.node) (fun d hd => by rw [upd_other _ _ (by omega)])]
      exact hf
    refine ⟨?_, fun hh => ?_⟩
    · show use (replaceChildFloor _ g p 0 fl) _ v ≤ _
      rw [use_replaceChildFloor, use_congr ((charge_walked hg).other v hund), use_congr (upd_other _ _ (by omega))]
      exact Nat.le_refl _
    · show use (replaceChildFloor _ g p 0 fl) _ 0 ≤ t.fundsAt _
      rw [use_replaceChildFloor]
      have := (charge_bounds hg 0).2.2 rfl
      rw [use_congr (upd_other (i := t.size) (j := 0) _ _ (by omega))] at this
      omega
  | setLimits s x c fl y =>
    obtain ⟨hvne, h0ne⟩ := hne hf.1
    obtain ⟨hc, g, r, hg, hr, ht⟩ := setLimits_some (fun hh => h0ne hh.symm) h
    have hp := ho x (by omega) hc.1
    have hvp : under t.node v (t.node x).parent = false := by
      cases hh : under t.node v (t.node x).parent with
      | false => rfl
      | true => have := hf.2; rw [under_parent (fun hh => h0ne hh.symm) hp hh] at this; cases this
    have f1par : ∀ d, (upd t.node x { t.node x with cap := c, floor := fl, expiry := y } d).parent
        = (t.node d).parent := fun d => by
      by_cases hd : d = x
      · subst hd; rw [upd_same]
      · rw [upd_other _ _ hd]
    have hu1 : under (upd t.node x { t.node x with cap := c, floor := fl, expiry := y }) v
        (t.node x).parent = false := by rw [under_congr (fun d _ => f1par d)]; exact hvp
    have hu2 : under g v (t.node x).parent = false := by rw [(charge_walked hg).under]; exact hu1
    subst ht
    refine ⟨?_, fun hh => ?_⟩
    · show use (replaceChildFloor _ r _ _ _) _ v ≤ _
      rw [use_replaceChildFloor, ← hr, use_congr ((refund_walked _ _ _ _).other v hu2),
        use_congr ((charge_walked hg).other v hu1), use_congr (upd_other _ _ hvne)]
      exact Nat.le_refl _
    · show use (replaceChildFloor _ r _ _ _) _ 0 ≤ t.fundsAt _
      rw [use_replaceChildFloor, ← hr]
      have e1 := refund_le (t.epochAt now) g (t.node x).parent
        (max (t.node x).floor (use t.node (t.epochAt now) x) - max fl (use t.node (t.epochAt now) x)) 0
      have e2 := (charge_bounds hg 0).2.2 rfl
      rw [use_congr (upd_other (i := x) (j := 0) _ _ h0ne)] at e2
      omega
  | setAuthority s x cl =>
    obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
    subst ht
    have hall : ∀ u, use (upd t.node x { t.node x with classical := cl }) (t.epochAt now) u = use t.node (t.epochAt now) u := by
      intro u
      by_cases hux : u = x
      · subst hux; unfold use Node.sync; rw [upd_same]; simp only; split <;> rfl
      · exact use_congr (upd_other _ _ hux)
    refine ⟨Nat.le_of_eq (hall v), fun hh => ?_⟩
    show use (upd t.node x _) _ 0 ≤ t.fundsAt _
    rw [hall 0]; exact hh
  | restrictPayees s x on =>
    obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
    subst ht
    refine ⟨Nat.le_of_eq (use_congr (upd_other _ _ (hne hf).1)), fun hh => ?_⟩
    show use (upd t.node x _) _ 0 ≤ t.fundsAt _
    rw [use_congr (upd_other _ _ (hne hf).2)]; exact hh
  | allowPayee s x m ok =>
    obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl
    subst ht; exact ⟨Nat.le_refl _, fun hh => hh⟩
  | stopNode s x =>
    obtain ⟨_, ht⟩ := step_stopNode_some h
    subst ht
    refine ⟨Nat.le_of_eq (use_doStop _ _ _ _), fun hh => ?_⟩
    rw [use_doStop]; exact hh
  | stopWithSecret x =>
    obtain ⟨_, ht⟩ := step_stopWithSecret_some h
    subst ht
    refine ⟨Nat.le_of_eq (use_doStop _ _ _ _), fun hh => ?_⟩
    rw [use_doStop]; exact hh
  | pay s m a =>
    obtain ⟨_, g, hg, ht⟩ := spend_some h
    subst ht
    refine ⟨Nat.le_of_eq (use_congr ((charge_walked hg).other v hf)), fun hh => ?_⟩
    have := (charge_bounds hg 0).2.2 rfl
    show use g _ 0 ≤ Tree.fundsAt _ _
    rw [fundsAt_now]; omega
  | reserve s m a expiry one =>
    obtain ⟨t1, h1, ht⟩ := step_reserve_some h
    obtain ⟨_, g, hg, ht1⟩ := spend_some h1
    subst ht; subst ht1
    refine ⟨Nat.le_of_eq (use_congr ((charge_walked hg).other v hf)), fun hh => ?_⟩
    have := (charge_bounds hg 0).2.2 rfl
    show use g _ 0 ≤ (if t.epochAt now = t.epochAt now then t.fundsAt (t.epochAt now) else _)
    simp only [ite_true]; omega
  | claim i q =>
    obtain ⟨_, ht⟩ := step_claim_some h
    subst ht; exact ⟨Nat.le_refl _, fun hh => hh⟩
  | release i ok =>
    obtain ⟨_, ht⟩ := step_release_some h
    have hle : ∀ u, use t'.node (t.epochAt now) u ≤ use t.node (t.epochAt now) u := by
      intro u; subst ht; simp only
      split
      · exact refund_le _ _ _ _ _
      · exact Nat.le_refl _
    refine ⟨hle v, fun hh => ?_⟩
    have h1 := hle 0
    have h2 : t.fundsAt (t.epochAt now) ≤ t'.fundsAt (t.epochAt now) := by
      subst ht; simp only [Tree.fundsAt, ite_true]; omega
    omega

/-- Any number of such requests within epoch `e`. -/
inductive LeavesFloorRun (v e : Nat) : State → State → Prop where
  | done (w : State) : LeavesFloorRun v e w w
  | step {w w' w'' : State} {now : Nat} {op : Op} : w.next now op = some w' →
      w.tree.epochAt now = e → LeavesFloor w.tree.node v op → LeavesFloorRun v e w' w'' → LeavesFloorRun v e w w''

/-- **Others cannot use up a floor.** Take any reachable state in which the money covers the floors. For the rest of the epoch, let anybody
ask for anything, with any keys: payments, reservations, new nodes, stops. Also the nodes above `v` may spend what they can. Only a
withdrawal, changes to `v` or a node above it, and what happens below `v` are left out. Afterwards `v` can still spend what was left
of its floor. -/
theorem floor_cannot_be_taken {w w' : State} {v e now payee a : Nat} (hw : Reachable w)
    (h : LeavesFloorRun v e w w') (hv : v < w.tree.size) (h0 : v ≠ 0) (he : w.epoch ≤ e) (hf : w.Funded e)
    (hnow : w'.time ≤ now) (hep : w.tree.epochAt now = e) (hal : w.tree.active now v = true)
    (hper : w.tree.payeeAllowed v payee = true) (ha : 0 < a)
    (hfl : use w.tree.node e v + a ≤ (w.tree.node v).floor) :
    ∃ w'', w'.next now (.pay v payee a) = some w'' := by
  induction h with
  | done w =>
    subst hep
    exact floor_pays hw hnow hv h0 ha hal hper hf hfl
  | @step w w1 w2 t op hn hte hfo _ ih =>
    have hw1 : Reachable w1 := hw.run (.cons hn (.nil _))
    have he1 := next_epoch hn
    obtain ⟨_, t1, hs, rfl⟩ := next_some hn
    have ho := (hw.inv (Nat.le_refl _)).shape.order
    have p1 := fun u hu => leavesFloor_path hs ho hv hfo (u := u) hu
    obtain ⟨p2, p3⟩ := leavesFloor_step hs ho hv hfo
    rw [hte] at p2 p3
    have hset := step_settings hs
    have hpar : ∀ c, c ≤ v → (t1.node c).parent = (w.tree.node c).parent := fun c hc =>
      (step_links hs (by omega)).1
    have hactive : t1.active now v = w.tree.active now v := pathAll_congr hpar fun u hu => by
      have := p1 u hu; simp [this.2.1, this.2.2.1]
    have hpermits : t1.payeeAllowed v payee = w.tree.payeeAllowed v payee := pathAll_congr hpar fun u hu => by
      have := p1 u hu; simp [this.2.2.2.1, this.2.2.2.2]
    have hflo := (p1 v (under_refl v)).1
    apply ih hw1 (Nat.lt_of_lt_of_le hv hset.2.2.2)
    · rw [he1.1, hte]; exact Nat.le_refl _
    · exact p3 hf
    · exact hnow
    · show t1.epochAt now = e
      rw [← hep]; simp [Tree.epochAt, hset.1]
    · show t1.active now v = true
      rw [hactive]; exact hal
    · show t1.payeeAllowed v payee = true
      rw [hpermits]; exact hper
    · show use t1.node e v + a ≤ (t1.node v).floor
      rw [hflo]; omega

end Leash
