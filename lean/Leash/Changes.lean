import Leash.Always

/-!
# What a request may change

For nodes that already exist: parent links never change, a stopped node stays stopped, and limits change
only by requests from above.
-/

namespace Leash

/-- The node that signs a request. Deposits, claims, releases and stopping with the secret need no signature. -/
def Op.signer : Op → Option Nat
  | .withdraw _ => some 0
  | .addNode s _ _ _ _ _ => some s
  | .setLimits s _ _ _ _ => some s
  | .setAuthority s _ _ => some s
  | .restrictPayees s _ _ => some s
  | .allowPayee s _ _ _ => some s
  | .stopNode s _ => some s
  | .pay v _ _ => some v
  | .reserve v _ _ _ => some v
  | .deposit _ | .stopWithSecret _ | .claim _ _ | .release _ _ => none

theorem spend_config {t t' : Tree} {now v payee a : Nat} (h : t.spend now v payee a = some t') (u : Nat) :
    (t'.node u).config = (t.node u).config := by
  obtain ⟨_, f, hf, ht⟩ := spend_some h
  subst ht; exact (charge_walked hf).config u

theorem spend_rest {t t' : Tree} {now v payee a : Nat} (h : t.spend now v payee a = some t') :
    t'.size = t.size ∧ t'.allowed = t.allowed ∧ t'.reservationCount = t.reservationCount ∧ t'.reservation = t.reservation
      ∧ t'.period = t.period := by
  obtain ⟨_, f, _, ht⟩ := spend_some h
  subst ht; exact ⟨rfl, rfl, rfl, rfl, rfl⟩

/-- Everything a successful `addNode` does. -/
theorem addNode_some {t t' : Tree} {now s p cap floor expiry : Nat} {cl : Bool}
    (h : t.step now (.addNode s p cap floor expiry cl) = some t') :
    (p < t.size ∧ under t.node s p = true ∧ t.mayAct now s = true ∧ t.active now p = true ∧ floor ≤ cap
      ∧ (t.node p).childFloors + floor ≤ (t.node p).floor ∧ (t.node p).depth < t.maxDepth
      ∧ (cl = true → t.pqOnly = false)) ∧
    ∃ g, charge (t.fundsAt (t.epochAt now)) (t.epochAt now)
        (upd t.node t.size (t.newNode (t.epochAt now) p cap floor expiry cl)) p floor = some g ∧
      t' = { t with
        size := t.size + 1
        node := replaceChildFloor (t.epochAt now) g p 0 floor
        allowed := upd t.allowed t.size (fun _ => false) } := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc
    refine ⟨hc, ?_⟩
    split at h
    · rename_i g hg; cases h; exact ⟨g, hg, rfl⟩
    · cases h
  · cases h

/-- Everything a successful `setLimits` does to a node other than the root. -/
theorem setLimits_some {t t' : Tree} {now s v cap floor expiry : Nat} (h0 : v ≠ 0)
    (h : t.step now (.setLimits s v cap floor expiry) = some t') :
    (v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true ∧ t.notStopped v = true
      ∧ (t.node v).childFloors ≤ floor ∧ floor ≤ cap) ∧
    ∃ g r, charge (t.fundsAt (t.epochAt now)) (t.epochAt now)
        (upd t.node v { t.node v with cap := cap, floor := floor, expiry := expiry }) (t.node v).parent
        (max floor (use t.node (t.epochAt now) v) - max (t.node v).floor (use t.node (t.epochAt now) v))
          = some g ∧
      refund (t.epochAt now) g (t.node v).parent
        (max (t.node v).floor (use t.node (t.epochAt now) v) - max floor (use t.node (t.epochAt now) v)) = r ∧
      t' = { t with node := replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor } := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc
    refine ⟨hc, ?_⟩
    split at h
    · split at h
      · rename_i g hg
        cases h
        exact ⟨g, _, hg, rfl, rfl⟩
      · cases h
    · cases h
  · cases h

theorem setLimits_root_some {t t' : Tree} {now s cap floor expiry : Nat}
    (h : t.step now (.setLimits s 0 cap floor expiry) = some t') :
    t.mayChange s 0 = true ∧ t.mayAct now s = true ∧ floor = cap ∧
    t' = { t with node := upd t.node 0 { t.node 0 with cap := cap, floor := floor, expiry := expiry } } := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc
    simp only [ite_true] at h
    split at h
    · rename_i hf; cases h; exact ⟨hc.2.1, hc.2.2.1, hf, rfl⟩
    · cases h
  · cases h

/-- Nodes other than the new one and its parent keep everything; only the child floors of the parent change. -/
theorem addNode_old {t t' : Tree} {now s p cap floor expiry : Nat} {cl : Bool}
    (h : t.step now (.addNode s p cap floor expiry cl) = some t') {u : Nat} (hu : u ≠ t.size) :
    (t'.node u).parent = (t.node u).parent ∧ (t'.node u).cap = (t.node u).cap
    ∧ (t'.node u).floor = (t.node u).floor ∧ (t'.node u).expiry = (t.node u).expiry
    ∧ (t'.node u).stopped = (t.node u).stopped ∧ (t'.node u).restricted = (t.node u).restricted
    ∧ (t'.node u).classical = (t.node u).classical ∧ (t'.node u).depth = (t.node u).depth := by
  obtain ⟨_, g, hg, ht⟩ := addNode_some h
  subst ht
  have hc := (charge_walked hg).config u
  rw [upd_other _ _ hu] at hc
  simp only
  by_cases hup : u = p
  · subst hup
    simp [replaceChildFloor, config_parent hc, config_cap hc, config_floor hc, config_expiry hc, config_stopped hc]
    refine ⟨?_, ?_, ?_⟩ <;> (unfold Node.sync; split <;> simp [config_restricted hc, config_classical hc, config_depth hc])
  · rw [replaceChildFloor_other _ _ _ _ hup]
    exact ⟨config_parent hc, config_cap hc, config_floor hc, config_expiry hc, config_stopped hc,
      config_restricted hc, config_classical hc, config_depth hc⟩

theorem addNode_new {t t' : Tree} {now s p cap floor expiry : Nat} {cl : Bool}
    (h : t.step now (.addNode s p cap floor expiry cl) = some t') :
    t'.node t.size = t.newNode (t.epochAt now) p cap floor expiry cl := by
  obtain ⟨hc, g, hg, ht⟩ := addNode_some h
  subst ht
  simp only
  rw [replaceChildFloor_other _ _ _ _ (by omega), (charge_walked hg).other, upd_same]
  cases hh : under (upd t.node t.size (t.newNode (t.epochAt now) p cap floor expiry cl)) t.size p with
  | false => rfl
  | true => have := under_le hh; omega

theorem setLimits_old {t t' : Tree} {now s v cap floor expiry : Nat}
    (h : t.step now (.setLimits s v cap floor expiry) = some t') (u : Nat) :
    (t'.node u).parent = (t.node u).parent ∧ (t'.node u).stopped = (t.node u).stopped
    ∧ (t'.node u).restricted = (t.node u).restricted ∧ (t'.node u).classical = (t.node u).classical
    ∧ (t'.node u).depth = (t.node u).depth
    ∧ (u ≠ v → (t'.node u).cap = (t.node u).cap ∧ (t'.node u).floor = (t.node u).floor
        ∧ (t'.node u).expiry = (t.node u).expiry) := by
  by_cases h0 : v = 0
  · subst h0
    obtain ⟨_, _, _, ht⟩ := setLimits_root_some h
    subst ht
    simp only
    by_cases hu : u = 0
    · subst hu; rw [upd_same]; simp
    · rw [upd_other _ _ hu]; simp
  · obtain ⟨_, g, r, hg, hr, ht⟩ := setLimits_some h0 h
    subst ht
    have hc : (r u).config = (upd t.node v { t.node v with cap := cap, floor := floor, expiry := expiry } u).config := by
      rw [← hr]; exact ((refund_walked _ _ _ _).config u).trans ((charge_walked hg).config u)
    simp only
    have key : ∀ (x : Node), (r u).config = x.config →
        (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).parent = x.parent
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).stopped = x.stopped
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).restricted = x.restricted
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).classical = x.classical
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).depth = x.depth
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).cap = x.cap
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).floor = x.floor
        ∧ (replaceChildFloor (t.epochAt now) r (t.node v).parent (t.node v).floor floor u).expiry = x.expiry := by
      intro x hx
      by_cases hup : u = (t.node v).parent
      · subst hup
        simp [replaceChildFloor, config_parent hx, config_cap hx, config_floor hx, config_expiry hx, config_stopped hx]
        refine ⟨?_, ?_, ?_⟩ <;>
          (unfold Node.sync; split <;> simp [config_restricted hx, config_classical hx, config_depth hx])
      · rw [replaceChildFloor_other _ _ _ _ hup]
        exact ⟨config_parent hx, config_stopped hx, config_restricted hx, config_classical hx, config_depth hx,
          config_cap hx, config_floor hx, config_expiry hx⟩
    by_cases huv : u = v
    · subst huv
      rw [upd_same] at hc
      obtain ⟨k1, k2, k3, k4, k5, _⟩ := key _ hc
      exact ⟨k1, k2, k3, k4, k5, fun hh => absurd rfl hh⟩
    · rw [upd_other _ _ huv] at hc
      obtain ⟨k1, k2, k3, k4, k5, k6, k7, k8⟩ := key _ hc
      exact ⟨k1, k2, k3, k4, k5, fun _ => ⟨k6, k7, k8⟩⟩

theorem doStop_rest (t : Tree) (e v u : Nat) : ((t.doStop e v).node u).expiry = (t.node u).expiry
    ∧ ((t.doStop e v).node u).restricted = (t.node u).restricted
    ∧ ((t.doStop e v).node u).classical = (t.node u).classical
    ∧ ((t.doStop e v).node u).depth = (t.node u).depth := by
  have rep : ∀ (f : Nat → Node) (p old new : Nat), (replaceChildFloor e f p old new u).expiry = (f u).expiry
      ∧ (replaceChildFloor e f p old new u).restricted = (f u).restricted
      ∧ (replaceChildFloor e f p old new u).classical = (f u).classical
      ∧ (replaceChildFloor e f p old new u).depth = (f u).depth := by
    intro f p old new
    by_cases hup : u = p
    · subst hup
      simp only [replaceChildFloor, upd_same]
      unfold Node.sync; split <;> simp
    · rw [replaceChildFloor_other _ _ _ _ hup]; simp
  rw [doStop_node]
  by_cases hv : v = 0
  · subst hv; by_cases hu : u = 0 <;> simp [hu]
  · by_cases hu : u = v
    · subst hu; simpa [hv] using rep t.node (t.node u).parent (t.node u).floor 0
    · simpa [hv, hu] using rep t.node (t.node v).parent (t.node v).floor 0

theorem step_stopNode_some {t t' : Tree} {now s v : Nat} (h : t.step now (.stopNode s v) = some t') :
    (v < t.size ∧ under t.node s v = true ∧ t.mayAct now s = true ∧ (t.node v).stopped = false)
      ∧ t' = t.doStop (t.epochAt now) v := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc; cases h; exact ⟨hc, rfl⟩
  · cases h

theorem step_stopWithSecret_some {t t' : Tree} {now v : Nat} (h : t.step now (.stopWithSecret v) = some t') :
    (v < t.size ∧ (t.node v).stopped = false) ∧ t' = t.doStop (t.epochAt now) v := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc; cases h; exact ⟨hc, rfl⟩
  · cases h

theorem step_reserve_some {t t' : Tree} {now v payee a expiry : Nat}
    (h : t.step now (.reserve v payee a expiry) = some t') : ∃ t1, t.spend now v payee a = some t1 ∧
      t' = { t1 with
        reservationCount := t.reservationCount + 1
        reservation := upd t.reservation t.reservationCount
          { node := v, payee := payee, epoch := t.epochAt now, left := a, expiry := expiry } } := by
  simp only [Tree.step] at h
  split at h
  · split at h
    · rename_i t1 ht1; cases h; exact ⟨t1, ht1, rfl⟩
    · cases h
  · cases h

/-- **No reservation lasts longer than the longest time that is allowed.** Afterwards anyone can release it. -/
theorem reserve_term {t t' : Tree} {now v payee a expiry : Nat}
    (h : t.step now (.reserve v payee a expiry) = some t') : expiry ≤ now + t.maxTerm := by
  simp only [Tree.step] at h
  split at h
  · assumption
  · cases h

theorem step_claim_some {t t' : Tree} {now i q : Nat} (h : t.step now (.claim i q) = some t') :
    (i < t.reservationCount ∧ 0 < q ∧ q ≤ (t.reservation i).left) ∧
      t' = { t with reservation := upd t.reservation i { t.reservation i with left := (t.reservation i).left - q } } := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc; cases h; exact ⟨hc, rfl⟩
  · cases h

theorem step_release_some {t t' : Tree} {now i : Nat} {ok : Bool} (h : t.step now (.release i ok) = some t') :
    (i < t.reservationCount ∧ 0 < (t.reservation i).left ∧ (ok = true ∨ (t.reservation i).expiry ≤ now)) ∧
      t' = { t with
        node := if (t.reservation i).epoch = t.epochAt now then
          refund (t.epochAt now) t.node (t.reservation i).node (t.reservation i).left else t.node
        free := t.free + (t.reservation i).left
        funds := t.fundsAt (t.epochAt now) + (if (t.reservation i).epoch = t.epochAt now then 0 else (t.reservation i).left)
        fundsEpoch := t.epochAt now
        reservation := upd t.reservation i { t.reservation i with left := 0 } } := by
  simp only [Tree.step] at h
  split at h
  · rename_i hc; cases h; exact ⟨hc, rfl⟩
  · cases h

theorem release_config {t t' : Tree} {now i : Nat} {ok : Bool} (h : t.step now (.release i ok) = some t')
    (u : Nat) : (t'.node u).config = (t.node u).config := by
  obtain ⟨_, ht⟩ := step_release_some h
  subst ht
  simp only
  split
  · exact (refund_walked _ _ _ _).config u
  · rfl

theorem step_flag_some {t t' : Tree} {now : Nat} : ∀ {op : Op}, t.step now op = some t' →
    (∀ s v cl, op = .setAuthority s v cl → v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true
      ∧ (cl = true → t.pqOnly = false ∧ v ≠ 0)
      ∧ t' = { t with node := upd t.node v { t.node v with classical := cl } }) ∧
    (∀ s v on, op = .restrictPayees s v on → v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true
      ∧ t' = { t with node := upd t.node v { t.node v with restricted := on } }) ∧
    (∀ s v m ok, op = .allowPayee s v m ok → v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true
      ∧ t' = { t with allowed := upd t.allowed v (upd (t.allowed v) m ok) }) := by
  intro op h
  refine ⟨?_, ?_, ?_⟩
  · intro s v cl ho; subst ho
    simp only [Tree.step] at h
    split at h
    · rename_i hc; cases h; exact ⟨hc.1, hc.2.1, hc.2.2.1, hc.2.2.2, rfl⟩
    · cases h
  · intro s v on ho; subst ho
    simp only [Tree.step] at h
    split at h
    · rename_i hc; cases h; exact ⟨hc.1, hc.2.1, hc.2.2, rfl⟩
    · cases h
  · intro s v m ok ho; subst ho
    simp only [Tree.step] at h
    split at h
    · rename_i hc; cases h; exact ⟨hc.1, hc.2.1, hc.2.2, rfl⟩
    · cases h

/-- Parent links and depths of existing nodes are fixed, and a stopped node stays stopped. -/
theorem step_links {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') {u : Nat}
    (hu : u < t.size) : (t'.node u).parent = (t.node u).parent ∧ (t'.node u).depth = (t.node u).depth
      ∧ ((t.node u).stopped = true → (t'.node u).stopped = true) := by
  have same : ∀ (n' : Node), n'.config = (t.node u).config → n'.parent = (t.node u).parent
      ∧ n'.depth = (t.node u).depth ∧ ((t.node u).stopped = true → n'.stopped = true) := fun n' hc =>
    ⟨config_parent hc, config_depth hc, fun hh => by rw [config_stopped hc]; exact hh⟩
  have stopcase : ∀ v, (((t.doStop (t.epochAt now) v).node u).parent = (t.node u).parent)
      ∧ ((t.doStop (t.epochAt now) v).node u).depth = (t.node u).depth
      ∧ ((t.node u).stopped = true → ((t.doStop (t.epochAt now) v).node u).stopped = true) := by
    intro v
    refine ⟨doStop_parent _ _ _ _, (doStop_rest _ _ _ _).2.2.2, fun hh => ?_⟩
    by_cases huv : u = v
    · subst huv; exact doStop_stopped_self _ _ _
    · rw [doStop_stopped_other _ _ huv]; exact hh
  cases op with
  | deposit a => simp only [Tree.step] at h; cases h; exact same _ rfl
  | withdraw a =>
    simp only [Tree.step] at h
    split at h <;> cases h; exact same _ rfl
  | addNode s p cap floor expiry cl =>
    have := addNode_old h (show u ≠ t.size by omega)
    exact ⟨this.1, this.2.2.2.2.2.2.2, fun hh => by rw [this.2.2.2.2.1]; exact hh⟩
  | setLimits s v cap floor expiry =>
    have := setLimits_old h u
    exact ⟨this.1, this.2.2.2.2.1, fun hh => by rw [this.2.1]; exact hh⟩
  | setAuthority s v cl =>
    obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
    subst ht; simp only
    by_cases huv : u = v
    · subst huv; rw [upd_same]; simp
    · rw [upd_other _ _ huv]; simp
  | restrictPayees s v on =>
    obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
    subst ht; simp only
    by_cases huv : u = v
    · subst huv; rw [upd_same]; simp
    · rw [upd_other _ _ huv]; simp
  | allowPayee s v m ok =>
    obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl
    subst ht; exact same _ rfl
  | stopNode s v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; exact stopcase v
  | stopWithSecret v => obtain ⟨_, ht⟩ := step_stopWithSecret_some h; subst ht; exact stopcase v
  | pay v m a => exact same _ (spend_config h u)
  | reserve v m a expiry =>
    obtain ⟨t1, h1, ht⟩ := step_reserve_some h
    subst ht; exact same _ (spend_config h1 u)
  | claim i q => obtain ⟨_, ht⟩ := step_claim_some h; subst ht; exact same _ rfl
  | release i ok => exact same _ (release_config h u)

/-- **Limits come from above.** The cap, floor, expiry, kind of authority and allowed payees of an existing node
change only by a request signed by a strict ancestor (or by the root for itself). -/
theorem step_limits {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') {u : Nat}
    (hu : u < t.size) :
    ((t'.node u).cap = (t.node u).cap ∧ (t'.node u).floor = (t.node u).floor
      ∧ (t'.node u).expiry = (t.node u).expiry ∧ (t'.node u).restricted = (t.node u).restricted
      ∧ (t'.node u).classical = (t.node u).classical ∧ t'.allowed u = t.allowed u)
    ∨ ∃ s, op.signer = some s ∧ t.mayChange s u = true ∧ t.mayAct now s = true := by
  have same : ∀ (n' : Node), n'.config = (t.node u).config → n'.cap = (t.node u).cap
      ∧ n'.floor = (t.node u).floor ∧ n'.expiry = (t.node u).expiry ∧ n'.restricted = (t.node u).restricted
      ∧ n'.classical = (t.node u).classical := fun n' hc =>
    ⟨config_cap hc, config_floor hc, config_expiry hc, config_restricted hc, config_classical hc⟩
  cases op with
  | deposit a => simp only [Tree.step] at h; cases h; exact Or.inl ⟨rfl, rfl, rfl, rfl, rfl, rfl⟩
  | withdraw a =>
    simp only [Tree.step] at h
    split at h <;> cases h; exact Or.inl ⟨rfl, rfl, rfl, rfl, rfl, rfl⟩
  | addNode s p cap floor expiry cl =>
    left
    have h1 := addNode_old h (show u ≠ t.size by omega)
    obtain ⟨_, g, _, ht⟩ := addNode_some h
    refine ⟨h1.2.1, h1.2.2.1, h1.2.2.2.1, h1.2.2.2.2.2.1, h1.2.2.2.2.2.2.1, ?_⟩
    subst ht; exact upd_other _ _ (by omega)
  | setLimits s v cap floor expiry =>
    by_cases huv : u = v
    · right
      subst huv
      by_cases h0 : u = 0
      · subst h0
        have := setLimits_root_some h
        exact ⟨s, rfl, this.1, this.2.1⟩
      · have := (setLimits_some h0 h).1
        exact ⟨s, rfl, this.2.1, this.2.2.1⟩
    · left
      have h1 := setLimits_old h u
      have h2 := h1.2.2.2.2.2 huv
      refine ⟨h2.1, h2.2.1, h2.2.2, h1.2.2.1, h1.2.2.2.1, ?_⟩
      by_cases h0 : v = 0
      · subst h0; obtain ⟨_, _, _, ht⟩ := setLimits_root_some h; subst ht; rfl
      · obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 h; subst ht; rfl
  | setAuthority s v cl =>
    obtain ⟨_, h2, h3, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
    by_cases huv : u = v
    · subst huv; exact Or.inr ⟨s, rfl, h2, h3⟩
    · left; subst ht; simp only; rw [upd_other _ _ huv]; simp
  | restrictPayees s v on =>
    obtain ⟨_, h2, h3, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
    by_cases huv : u = v
    · subst huv; exact Or.inr ⟨s, rfl, h2, h3⟩
    · left; subst ht; simp only; rw [upd_other _ _ huv]; simp
  | allowPayee s v m ok =>
    obtain ⟨_, h2, h3, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl
    by_cases huv : u = v
    · subst huv; exact Or.inr ⟨s, rfl, h2, h3⟩
    · left; subst ht; simp only; rw [upd_other _ _ huv]; simp
  | stopNode s v =>
    left; obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht
    have := doStop_rest t (t.epochAt now) v u
    exact ⟨doStop_cap _ _ _ _, doStop_floor _ _ _ _, this.1, this.2.1, this.2.2.1, rfl⟩
  | stopWithSecret v =>
    left; obtain ⟨_, ht⟩ := step_stopWithSecret_some h; subst ht
    have := doStop_rest t (t.epochAt now) v u
    exact ⟨doStop_cap _ _ _ _, doStop_floor _ _ _ _, this.1, this.2.1, this.2.2.1, rfl⟩
  | pay v m a =>
    have h1 := same _ (spend_config h u)
    exact Or.inl ⟨h1.1, h1.2.1, h1.2.2.1, h1.2.2.2.1, h1.2.2.2.2, by rw [(spend_rest h).2.1]⟩
  | reserve v m a expiry =>
    obtain ⟨t1, h2, ht⟩ := step_reserve_some h
    subst ht
    have h1 := same _ (spend_config h2 u)
    exact Or.inl ⟨h1.1, h1.2.1, h1.2.2.1, h1.2.2.2.1, h1.2.2.2.2, by simp only; rw [(spend_rest h2).2.1]⟩
  | claim i q =>
    obtain ⟨_, ht⟩ := step_claim_some h; subst ht; exact Or.inl ⟨rfl, rfl, rfl, rfl, rfl, rfl⟩
  | release i ok =>
    have h1 := same _ (release_config h u)
    obtain ⟨_, ht⟩ := step_release_some h
    refine Or.inl ⟨h1.1, h1.2.1, h1.2.2.1, h1.2.2.2.1, h1.2.2.2.2, ?_⟩
    subst ht; rfl

end Leash
