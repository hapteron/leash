import Leash.Order

/-!
# Who may do what

Keys, payees, depth. That a request really comes from its node is checked by the contracts, and is not modelled here.
-/

namespace Leash

/-- **Requests of an inactive node are refused.** Once a node is stopped or expired, or anything above it is, no request that
it signs is accepted. Only the root is exempt, so that the owner can always withdraw money and stop nodes. -/
theorem inactive_node_is_refused {t : Tree} {now s : Nat} {op : Op} (hs : op.signer = some s) (h0 : s ≠ 0)
    (hd : t.active now s = false) : t.step now op = none := by
  have hsp : t.mayAct now s = false := by simp [Tree.mayAct, h0, hd]
  cases op with
  | withdraw a => cases hs; exact absurd rfl h0
  | addNode s' p c f x cl => cases hs; simp [Tree.step, hsp]
  | setLimits s' v c f x => cases hs; simp [Tree.step, hsp]
  | setAuthority s' v cl => cases hs; simp [Tree.step, hsp]
  | restrictPayees s' v on => cases hs; simp [Tree.step, hsp]
  | allowPayee s' v m ok => cases hs; simp [Tree.step, hsp]
  | stopNode s' v => cases hs; simp [Tree.step, hsp]
  | pay v m a => cases hs; simp [Tree.step, Tree.spend, hd]
  | reserve v m a expiry one => cases hs; simp [Tree.step, Tree.spend, hd]
  | deposit a => cases hs
  | stopWithSecret v => cases hs
  | claim i q => cases hs
  | release i ok => cases hs

/-- **Only a node itself can spend its budget.** What is on record for node `v` grows only by a request
signed by `v`. -/
theorem own_key_only {w w' : State} {now : Nat} {op : Op} (h : w.next now op = some w') {v e : Nat}
    (hg : w.own v e < w'.own v e) : op.signer = some v := by
  obtain ⟨_, t, _, rfl⟩ := next_some h
  change w.own v e < w.ownAfter (w.tree.epochAt now) op v e at hg
  have add : ∀ x a, w.own v e < addAt w.own x (w.tree.epochAt now) a v e → x = v := by
    intro x a hh
    refine Classical.byContradiction fun hne => ?_
    have : ¬ (v = x ∧ e = w.tree.epochAt now) := fun h3 => hne h3.1.symm
    simp [addAt, this] at hh
  cases op with
  | pay x m a => rw [add x a hg]; rfl
  | reserve x m a expiry one => rw [add x a hg]; rfl
  | release i ok =>
    have := subAt_le w.own (w.tree.reservation i).node (w.tree.reservation i).epoch (w.tree.reservation i).left v e
    simp only [State.ownAfter] at hg; omega
  | deposit _ | withdraw _ | addNode _ _ _ _ _ _ | setLimits _ _ _ _ _ | setAuthority _ _ _ | restrictPayees _ _ _
  | allowPayee _ _ _ _ | stopNode _ _ | stopWithSecret _ | claim _ _ => exact absurd hg (Nat.lt_irrefl _)

/-- **Restrictions on payees hold for the whole branch.** Money is paid or reserved only for a payee that is allowed
by every restricted node from the one that pays up to the root. -/
theorem only_allowed_payees {w w' : State} (hw : Reachable w) {now v m a : Nat}
    (h : (w.next now (.pay v m a) = some w') ∨ ∃ expiry one, w.next now (.reserve v m a expiry one) = some w')
    {u : Nat} (hu : under w.tree.node u v = true) (hf : (w.tree.node u).restricted = true) :
    w.tree.allowed u m = true := by
  have ho := (hw.inv (Nat.le_refl _)).shape.order
  have key : ∀ t', w.tree.spend now v m a = some t' → w.tree.allowed u m = true := by
    intro t' hs
    obtain ⟨⟨hv, _, _, _, hp⟩, _⟩ := spend_some hs
    have := (pathAll_iff ho hv).1 hp u hu
    simpa [hf] using this
  rcases h with h | ⟨expiry, one, h⟩
  · obtain ⟨_, t, hs, _⟩ := next_some h; exact key t hs
  · obtain ⟨_, t, hs, _⟩ := next_some h
    obtain ⟨t1, h1, _⟩ := step_reserve_some hs
    exact key t1 h1

/-! ### Walks are short -/

/-- How many nodes a walk from `v` to the root visits. -/
def walkLength (f : Nat → Node) (v : Nat) : Nat :=
  if v = 0 then 1 else if _h : (f v).parent < v then walkLength f (f v).parent + 1 else 1
termination_by v

structure DepthOk (t : Tree) : Prop where
  root : (t.node 0).depth = 0
  step : ∀ c, 0 < c → c < t.size → (t.node c).depth = (t.node (t.node c).parent).depth + 1
  bound : ∀ c, c < t.size → (t.node c).depth ≤ t.maxDepth

theorem step_size {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') :
    t'.size = t.size ∨ ∃ s p c f x cl, op = .addNode s p c f x cl ∧ t'.size = t.size + 1 := by
  cases op with
  | deposit a => simp only [Tree.step] at h; cases h; exact Or.inl rfl
  | withdraw a => simp only [Tree.step] at h; split at h <;> cases h; exact Or.inl rfl
  | addNode s p c f x cl =>
    obtain ⟨_, g, _, ht⟩ := addNode_some h; subst ht; exact Or.inr ⟨s, p, c, f, x, cl, rfl, rfl⟩
  | setLimits s v c f x =>
    by_cases h0 : v = 0
    · subst h0; obtain ⟨_, _, _, ht⟩ := setLimits_root_some h; subst ht; exact Or.inl rfl
    · obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 h; subst ht; exact Or.inl rfl
  | setAuthority s v cl => obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl; subst ht; exact Or.inl rfl
  | restrictPayees s v on => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl; subst ht; exact Or.inl rfl
  | allowPayee s v m ok => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl; subst ht; exact Or.inl rfl
  | stopNode s v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; exact Or.inl rfl
  | stopWithSecret v => obtain ⟨_, ht⟩ := step_stopWithSecret_some h; subst ht; exact Or.inl rfl
  | pay v m a => exact Or.inl (spend_rest h).1
  | reserve v m a expiry one => obtain ⟨t1, h1, ht⟩ := step_reserve_some h; subst ht; exact Or.inl (spend_rest h1).1
  | claim i q => obtain ⟨_, ht⟩ := step_claim_some h; subst ht; exact Or.inl rfl
  | release i ok => obtain ⟨_, ht⟩ := step_release_some h; subst ht; exact Or.inl rfl

theorem depth_step {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') (hpos : 0 < t.size)
    (ho : Ordered t.node t.size) (hd : DepthOk t) : DepthOk t' := by
  have hlink := fun {u} (hu : u < t.size) => step_links h hu
  have hset := step_settings h
  refine ⟨?_, ?_, ?_⟩
  · rw [(hlink hpos).2.1]; exact hd.root
  · intro c h0 hc
    by_cases hold : c < t.size
    · have := ho c h0 hold
      rw [(hlink hold).2.1, (hlink hold).1, (hlink (by omega : (t.node c).parent < t.size)).2.1]
      exact hd.step c h0 hold
    · rcases step_size h with h1 | ⟨s, p, cp, f, x, cl, hop, h1⟩
      · omega
      · subst hop
        have : c = t.size := by omega
        subst this
        have hp := (addNode_some h).1.1
        rw [addNode_new h]
        show (t.node p).depth + 1 = (t'.node p).depth + 1
        rw [(hlink hp).2.1]
  · intro c hc
    rw [hset.2.1]
    by_cases hold : c < t.size
    · rw [(hlink hold).2.1]; exact hd.bound c hold
    · rcases step_size h with h1 | ⟨s, p, cp, f, x, cl, hop, h1⟩
      · omega
      · subst hop
        have : c = t.size := by omega
        subst this
        rw [addNode_new h]
        have := (addNode_some h).1.2.2.2.2.2.2.1
        show (t.node p).depth + 1 ≤ t.maxDepth
        omega

theorem Reachable.depth {w : State} (hw : Reachable w) : DepthOk w.tree := by
  obtain ⟨p, d, m, c, y, q, now, ops, hr⟩ := hw
  have h0 : DepthOk (State.start p d m c y q now).tree := by
    refine ⟨rfl, fun c h0 hc => ?_, fun c hc => ?_⟩
    · have : c < 1 := hc
      omega
    · have : c < 1 := hc
      have : c = 0 := by omega
      subst this; exact Nat.zero_le _
  have hi : Inv (State.start p d m c y q now) (State.epoch (State.start p d m c y q now)) := Inv.start _ _ _ _ _ _ _ _
  generalize State.start p d m c y q now = w0 at hr h0 hi
  induction hr with
  | nil => exact h0
  | cons hn _ ih =>
    have hi' := hi.next hn
    obtain ⟨_, t, hs, rfl⟩ := next_some hn
    exact ih (depth_step hs hi.shape.pos hi.shape.order h0) hi'

/-- **Walks are short.** No walk visits more than `maxDepth + 1` nodes, however large the tree is and
whoever adds nodes, so there is a fixed limit on the gas for a payment or for stopping a node. -/
theorem walks_are_short {w : State} (hw : Reachable w) {v : Nat} (hv : v < w.tree.size) :
    walkLength w.tree.node v ≤ w.tree.maxDepth + 1 := by
  have hd := hw.depth
  have ho := (hw.inv (Nat.le_refl _)).shape.order
  have key : ∀ v, v < w.tree.size → walkLength w.tree.node v = (w.tree.node v).depth + 1 := by
    intro v
    induction v using Nat.strongRecOn with
    | _ v ih =>
      intro hv
      rw [walkLength]
      by_cases h0 : v = 0
      · subst h0; simp [hd.root]
      · have hp := ho v (by omega) hv
        simp only [h0, hp, ite_false, dite_true]
        rw [ih _ hp (by omega), hd.step v (by omega) hv]
  rw [key v hv]
  have := hd.bound v hv
  omega

end Leash
