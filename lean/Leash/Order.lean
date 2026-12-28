import Leash.Money

/-!
# Order does not matter

Agents submit at the same time and a sequencer decides who goes first. For payments made at the same
moment this gives it no power: a set of payments that is accepted in one order is accepted in every
order, and leaves exactly the same state.
-/

namespace Leash

theorem setUse_setUse_same (f : Nat → Node) (e v x y : Nat) :
    setUse (setUse f e v x) e v y = setUse f e v y := by
  funext u
  by_cases h : u = v
  · subst h
    have h1 : (setUse f e u x u).sync e = setUse f e u x u := by
      apply Node.sync_of_epoch; simp [setUse]
    simp only [setUse, upd_same] at h1 ⊢
    rw [h1]
  · rw [setUse_other _ _ _ h, setUse_other _ _ _ h, setUse_other _ _ _ h]

theorem setUse_comm (f : Nat → Node) (e x y : Nat) {v w : Nat} (h : v ≠ w) :
    setUse (setUse f e v x) e w y = setUse (setUse f e w y) e v x := by
  funext u
  by_cases h1 : u = v
  · subst h1
    rw [setUse_other _ _ _ h]
    simp only [setUse, upd_same, upd_other _ _ h]
  · by_cases h2 : u = w
    · subst h2
      rw [setUse_other (setUse f e u y) _ _ h1]
      simp only [setUse, upd_same, upd_other _ _ h1]
    · rw [setUse_other _ _ _ h2, setUse_other _ _ _ h1, setUse_other _ _ _ h1, setUse_other _ _ _ h2]

/-- An edit at a node with a larger number does not change a walk from `w`. -/
theorem charge_above {limit e : Nat} {f : Nat → Node} {v x w b : Nat} (h : w < v) :
    charge limit e (setUse f e v x) w b = (charge limit e f w b).map (fun g => setUse g e v x) := by
  induction w using Nat.strongRecOn generalizing f b with
  | _ w ih =>
    have hwv : w ≠ v := by omega
    rw [charge_eq, charge_eq limit e f w b, use_setUse_other _ _ _ hwv, setUse_other _ _ _ hwv]
    by_cases hb : b = 0
    · simp [hb]
    · simp only [hb, ite_false]
      by_cases hcap : use f e w + b ≤ (f w).cap
      · simp only [hcap, ite_true]
        by_cases h0 : w = 0
        · simp only [h0, ite_true]
          by_cases hl : use f e 0 + b ≤ limit
          · simp only [hl, ite_true, Option.map_some]
            rw [setUse_comm _ _ _ _ (by omega)]
          · simp only [hl, ite_false, Option.map_none]
        · simp only [h0, ite_false]
          by_cases hp : (f w).parent < w
          · simp only [hp, ite_true]
            rw [setUse_comm _ _ _ _ (by omega : v ≠ w), ih _ hp (by omega)]
          · simp only [hp, ite_false, Option.map_none]
      · simp only [hcap, ite_false, Option.map_none]

/-- One step of the walk, with the edit at `v` pulled out in front. -/
theorem charge_unroll {limit e : Nat} {f : Nat → Node} {v a : Nat} (ha : a ≠ 0) (h0 : v ≠ 0)
    (hp : (f v).parent < v) : charge limit e f v a =
      if use f e v + a ≤ (f v).cap then
        (charge limit e f (f v).parent ((f v).cost (use f e v + a) - (f v).cost (use f e v))).map
          (fun g => setUse g e v (use f e v + a))
      else none := by
  rw [charge_eq]
  simp only [ha, h0, hp, ite_true, ite_false]
  rw [charge_above hp]

theorem bind_congr {α β : Type} {x : Option α} {f g : α → Option β} (h : ∀ a, x = some a → f a = g a) :
    x.bind f = x.bind g := by
  cases x with
  | none => rfl
  | some a => exact h a rfl

theorem charge_self {limit e : Nat} {f g : Nat → Node} {v p a : Nat} (h : charge limit e f p a = some g)
    (hpv : p < v) : g v = f v :=
  (charge_walked h).other v (by
    cases hh : under f v p with
    | false => rfl
    | true => have := under_le hh; omega)

/-- Two charges at one node are one charge of the sum. -/
theorem charge_add {limit e n : Nat} {f : Nat → Node} {v a b : Nat} (ho : Ordered f n) (hv : v < n) :
    (charge limit e f v a).bind (fun g => charge limit e g v b) = charge limit e f v (a + b) := by
  induction v using Nat.strongRecOn generalizing f a b with
  | _ v ih =>
    by_cases ha : a = 0
    · subst ha; simp [charge_zero]
    by_cases hb : b = 0
    · subst hb
      simp only [Nat.add_zero, charge_zero]
      cases charge limit e f v a <;> rfl
    have hab : a + b ≠ 0 := by omega
    by_cases h0 : v = 0
    · subst h0
      rw [charge_eq, charge_eq limit e f 0 (a + b)]
      simp only [ha, hab, ite_true, ite_false]
      by_cases h1 : use f e 0 + a ≤ (f 0).cap
      · simp only [h1, ite_true]
        by_cases h2 : use f e 0 + a ≤ limit
        · simp only [h2, ite_true, Option.bind_some]
          rw [charge_eq, use_setUse_same]
          simp only [hb, ite_true, ite_false, config_cap (setUse_config f e 0 _ 0), setUse_setUse_same,
            Nat.add_assoc]
        · have h3 : ¬ use f e 0 + (a + b) ≤ limit := by omega
          simp only [h2, h3, ite_false, Option.bind_none]; split <;> rfl
      · have h3 : ¬ use f e 0 + (a + b) ≤ (f 0).cap := by omega
        simp only [h1, h3, ite_false, Option.bind_none]
    · have hp := ho v (by omega) hv
      rw [charge_unroll ha h0 hp, charge_unroll hab h0 hp]
      by_cases h1 : use f e v + a ≤ (f v).cap
      · simp only [h1, ite_true]
        have step2 : ∀ g, charge limit e f (f v).parent ((f v).cost (use f e v + a) - (f v).cost (use f e v)) = some g →
            charge limit e (setUse g e v (use f e v + a)) v b =
              if use f e v + (a + b) ≤ (f v).cap then
                (charge limit e g (f v).parent
                  ((f v).cost (use f e v + (a + b)) - (f v).cost (use f e v + a))).map
                  (fun g' => setUse g' e v (use f e v + (a + b)))
              else none := by
          intro g hg
          have hgv := charge_self hg hp
          have hcfg := setUse_config g e v (use f e v + a) v
          rw [charge_unroll hb h0 (by rw [config_parent hcfg, hgv]; exact hp), use_setUse_same,
            config_cap hcfg, config_parent hcfg, hgv]
          have hcost : ∀ x, (setUse g e v (use f e v + a) v).cost x = (f v).cost x := by
            intro x; simp only [Node.cost, config_floor hcfg, hgv]
          simp only [hcost, Nat.add_assoc, charge_above hp, Option.map_map]
          split
          · congr 1; funext g'; simp [Function.comp, setUse_setUse_same]
          · rfl
        by_cases h2 : use f e v + (a + b) ≤ (f v).cap
        · simp only [h2, ite_true] at step2 ⊢
          have ih' := ih _ hp (f := f) (a := (f v).cost (use f e v + a) - (f v).cost (use f e v))
            (b := (f v).cost (use f e v + (a + b)) - (f v).cost (use f e v + a)) ho (by omega)
          have hsum : (f v).cost (use f e v + a) - (f v).cost (use f e v)
              + ((f v).cost (use f e v + (a + b)) - (f v).cost (use f e v + a))
              = (f v).cost (use f e v + (a + b)) - (f v).cost (use f e v) := by
            simp only [Node.cost]; omega
          rw [hsum] at ih'
          rw [← ih']
          cases hg : charge limit e f (f v).parent ((f v).cost (use f e v + a) - (f v).cost (use f e v)) with
          | none => rfl
          | some g => simp only [Option.map_some, Option.bind_some]; exact step2 g hg
        · simp only [h2, ite_false] at step2 ⊢
          cases hg : charge limit e f (f v).parent ((f v).cost (use f e v + a) - (f v).cost (use f e v)) with
          | none => rfl
          | some g => simp only [Option.map_some, Option.bind_some]; exact step2 g hg
      · have h2 : ¬ use f e v + (a + b) ≤ (f v).cap := by omega
        simp only [h1, h2, ite_false, Option.bind_none]

/-- The larger number first: apply its own edit last, then use the induction hypothesis on its parent. -/
theorem charge_comm_aux {limit e n : Nat} {f : Nat → Node} {v w a b : Nat} (ho : Ordered f n) (hv : v < n)
    (hwv : w < v) (ha : a ≠ 0)
    (ih : ∀ c, (charge limit e f (f v).parent c).bind (fun g => charge limit e g w b)
      = (charge limit e f w b).bind (fun g => charge limit e g (f v).parent c)) :
    (charge limit e f v a).bind (fun g => charge limit e g w b)
      = (charge limit e f w b).bind (fun g => charge limit e g v a) := by
  have h0 : v ≠ 0 := by omega
  have hp := ho v (by omega) hv
  have right : ∀ g, charge limit e f w b = some g → charge limit e g v a =
      if use f e v + a ≤ (f v).cap then
        (charge limit e g (f v).parent ((f v).cost (use f e v + a) - (f v).cost (use f e v))).map
          (fun g' => setUse g' e v (use f e v + a))
      else none := by
    intro g hg
    have hgv := charge_self hg hwv
    rw [charge_unroll ha h0 (by rw [hgv]; exact hp), use_congr hgv, hgv]
  rw [bind_congr right, charge_unroll ha h0 hp]
  by_cases hcap : use f e v + a ≤ (f v).cap
  · simp only [hcap, ite_true]
    have ih' := ih ((f v).cost (use f e v + a) - (f v).cost (use f e v))
    generalize (f v).cost (use f e v + a) - (f v).cost (use f e v) = c at ih'
    have e1 : ((charge limit e f (f v).parent c).map (fun g => setUse g e v (use f e v + a))).bind
          (fun g => charge limit e g w b)
        = ((charge limit e f (f v).parent c).bind (fun g => charge limit e g w b)).map
          (fun g => setUse g e v (use f e v + a)) := by
      cases charge limit e f (f v).parent c with
      | none => rfl
      | some g => simp only [Option.map_some, Option.bind_some]; exact charge_above hwv
    have e2 : (charge limit e f w b).bind (fun g => (charge limit e g (f v).parent c).map
          (fun g' => setUse g' e v (use f e v + a)))
        = ((charge limit e f w b).bind (fun g => charge limit e g (f v).parent c)).map
          (fun g => setUse g e v (use f e v + a)) := by
      cases charge limit e f w b with
      | none => rfl
      | some g => rfl
    rw [e1, e2, ih']
  · simp only [hcap, ite_false, Option.bind_none]
    cases charge limit e f w b <;> rfl

theorem charge_comm {limit e n : Nat} {f : Nat → Node} {v w a b : Nat} (ho : Ordered f n) (hv : v < n)
    (hw : w < n) : (charge limit e f v a).bind (fun g => charge limit e g w b)
      = (charge limit e f w b).bind (fun g => charge limit e g v a) := by
  induction hk : v + w using Nat.strongRecOn generalizing f v w a b with
  | _ k ih =>
    by_cases ha : a = 0
    · subst ha; simp only [charge_zero, Option.bind_some]; cases charge limit e f w b <;> rfl
    by_cases hb : b = 0
    · subst hb; simp only [charge_zero, Option.bind_some]; cases charge limit e f v a <;> rfl
    rcases Nat.lt_trichotomy v w with h | h | h
    · have hp := ho w (by omega) hw
      exact (charge_comm_aux ho hw h hb (fun c => ih _ (by omega) ho (by omega) hv rfl)).symm
    · subst h; rw [charge_add ho hv, charge_add ho hv, Nat.add_comm]
    · have hp := ho v (by omega) hv
      exact charge_comm_aux ho hv h ha (fun c => ih _ (by omega) ho (by omega) hw rfl)

/-! ### Whole payments -/

theorem spend_map (t : Tree) (now v payee a : Nat) : t.spend now v payee a =
    if v < t.size ∧ 0 < a ∧ a ≤ t.free ∧ t.active now v = true ∧ t.payeeAllowed v payee = true then
      (charge (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v a).map (fun f =>
        { t with node := f, free := t.free - a, funds := t.fundsAt (t.epochAt now),
                 fundsEpoch := t.epochAt now })
    else none := by
  unfold Tree.spend
  simp only
  split
  · cases charge (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v a <;> rfl
  · rfl

/-- A second payment at the same moment, seen from the state before the first. -/
theorem spend_after (t : Tree) (f : Nat → Node) (c now v payee a : Nat) :
    ({ t with node := f, free := c, funds := t.fundsAt (t.epochAt now),
              fundsEpoch := t.epochAt now } : Tree).spend now v payee a =
    if v < t.size ∧ 0 < a ∧ a ≤ c
        ∧ ({ t with node := f, free := c, funds := t.fundsAt (t.epochAt now),
                    fundsEpoch := t.epochAt now } : Tree).active now v = true
        ∧ ({ t with node := f, free := c, funds := t.fundsAt (t.epochAt now),
                    fundsEpoch := t.epochAt now } : Tree).payeeAllowed v payee = true then
      (charge (t.fundsAt (t.epochAt now)) (t.epochAt now) f v a).map (fun g =>
        { t with node := g, free := c - a, funds := t.fundsAt (t.epochAt now),
                 fundsEpoch := t.epochAt now })
    else none := by
  have e1 : ({ t with node := f, free := c, funds := t.fundsAt (t.epochAt now),
                      fundsEpoch := t.epochAt now } : Tree).epochAt now = t.epochAt now := rfl
  rw [spend_map, e1, fundsAt_now]

theorem spend_same_rules {t t' : Tree} {now v payee a : Nat} (h : t.spend now v payee a = some t') :
    (∀ x, t'.active now x = t.active now x) ∧ (∀ x m, t'.payeeAllowed x m = t.payeeAllowed x m) := by
  have hc := spend_config h
  have hr := spend_rest h
  refine ⟨fun x => pathAll_congr (fun c _ => config_parent (hc c)) fun u _ => ?_,
    fun x m => pathAll_congr (fun c _ => config_parent (hc c)) fun u _ => ?_⟩
  · simp [config_stopped (hc u), config_expiry (hc u)]
  · simp [config_restricted (hc u), hr.2.1]

theorem spend_comm {t : Tree} (ho : Ordered t.node t.size) (now v m a w m' b : Nat) :
    (t.spend now v m a).bind (fun t' => t'.spend now w m' b)
      = (t.spend now w m' b).bind (fun t' => t'.spend now v m a) := by
  -- both sides, written as one condition and two charges
  have key : ∀ v m a w m' b, (t.spend now v m a).bind (fun t' => t'.spend now w m' b) =
      if (v < t.size ∧ 0 < a ∧ t.active now v = true ∧ t.payeeAllowed v m = true)
          ∧ (w < t.size ∧ 0 < b ∧ t.active now w = true ∧ t.payeeAllowed w m' = true) ∧ a + b ≤ t.free then
        ((charge (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v a).bind (fun f =>
          charge (t.fundsAt (t.epochAt now)) (t.epochAt now) f w b)).map (fun f =>
            { t with node := f, free := t.free - (a + b), funds := t.fundsAt (t.epochAt now),
                     fundsEpoch := t.epochAt now })
      else none := by
    intro v m a w m' b
    rw [spend_map]
    by_cases h1 : v < t.size ∧ 0 < a ∧ a ≤ t.free ∧ t.active now v = true ∧ t.payeeAllowed v m = true
    · simp only [h1, and_self, ite_true, true_and]
      cases hc : charge (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v a with
      | none => simp only [Option.map_none, Option.bind_none]; split <;> rfl
      | some f =>
        simp only [Option.map_some, Option.bind_some]
        have hs : t.spend now v m a = some
            { t with node := f, free := t.free - a, funds := t.fundsAt (t.epochAt now),
                     fundsEpoch := t.epochAt now } := by
          rw [spend_map]; simp only [h1, and_self, ite_true, hc, Option.map_some]
        obtain ⟨r1, r2⟩ := spend_same_rules hs
        rw [spend_after, r1, r2]
        have hle : (b ≤ t.free - a) ↔ (a + b ≤ t.free) := by have := h1.2.2.1; omega
        by_cases h2 : (w < t.size ∧ 0 < b ∧ t.active now w = true ∧ t.payeeAllowed w m' = true) ∧ a + b ≤ t.free
        · obtain ⟨⟨h3, h4, h5, h6⟩, h7⟩ := h2
          have h8 := hle.2 h7
          simp only [h3, h4, h5, h6, h7, h8, and_self, ite_true, Nat.sub_sub]
        · have h3 : ¬ (w < t.size ∧ 0 < b ∧ b ≤ t.free - a ∧ t.active now w = true ∧ t.payeeAllowed w m' = true) :=
            fun hh => h2 ⟨⟨hh.1, hh.2.1, hh.2.2.2.1, hh.2.2.2.2⟩, hle.1 hh.2.2.1⟩
          simp only [h2, h3, ite_false]
    · have h2 : ¬ ((v < t.size ∧ 0 < a ∧ t.active now v = true ∧ t.payeeAllowed v m = true)
          ∧ (w < t.size ∧ 0 < b ∧ t.active now w = true ∧ t.payeeAllowed w m' = true) ∧ a + b ≤ t.free) :=
        fun hh => h1 ⟨hh.1.1, hh.1.2.1, by omega, hh.1.2.2.1, hh.1.2.2.2⟩
      simp only [h1, h2, ite_false, Option.bind_none]
  rw [key, key]
  by_cases hh : (v < t.size ∧ 0 < a ∧ t.active now v = true ∧ t.payeeAllowed v m = true)
      ∧ (w < t.size ∧ 0 < b ∧ t.active now w = true ∧ t.payeeAllowed w m' = true) ∧ a + b ≤ t.free
  · have hh' : (w < t.size ∧ 0 < b ∧ t.active now w = true ∧ t.payeeAllowed w m' = true)
        ∧ (v < t.size ∧ 0 < a ∧ t.active now v = true ∧ t.payeeAllowed v m = true) ∧ b + a ≤ t.free :=
      ⟨hh.2.1, hh.1, by omega⟩
    simp only [hh, hh', and_self, ite_true]
    rw [charge_comm ho hh.1.1 hh.2.1.1, Nat.add_comm a b]
  · have hh' : ¬ ((w < t.size ∧ 0 < b ∧ t.active now w = true ∧ t.payeeAllowed w m' = true)
        ∧ (v < t.size ∧ 0 < a ∧ t.active now v = true ∧ t.payeeAllowed v m = true) ∧ b + a ≤ t.free) :=
      fun h3 => hh ⟨h3.2.1, h3.1, by omega⟩
    simp only [hh, hh', ite_false]

/-- Submit payments `(agent, payee, amount)` one after the other at one moment. -/
def Tree.payAll (now : Nat) : List (Nat × Nat × Nat) → Tree → Option Tree
  | [], t => some t
  | (v, m, a) :: rest, t => (t.spend now v m a).bind (Tree.payAll now rest)

/-- **Order does not matter.** For payments at one moment, acceptance of the whole set and the state it
leaves are the same in every order. Whoever decides the order of transactions can neither prevent a
payment that fits nor make one possible that does not. -/
theorem order_does_not_matter {t : Tree} (ho : Ordered t.node t.size) (now : Nat)
    {xs ys : List (Nat × Nat × Nat)} (h : xs.Perm ys) : Tree.payAll now xs t = Tree.payAll now ys t := by
  induction h generalizing t with
  | nil => rfl
  | cons x _ ih =>
    obtain ⟨v, m, a⟩ := x
    simp only [Tree.payAll]
    apply bind_congr
    intro t' ht'
    apply ih
    rw [(spend_rest ht').1]
    exact ho.congr fun c => config_parent (spend_config ht' c)
  | swap x y l =>
    obtain ⟨v, m, a⟩ := x
    obtain ⟨w, m', b⟩ := y
    simp only [Tree.payAll]
    have := congrArg (fun o => o.bind (Tree.payAll now l)) (spend_comm ho now w m' b v m a)
    simpa only [Option.bind_assoc] using this
  | trans _ _ ih1 ih2 => rw [ih1 ho, ih2 ho]

end Leash
