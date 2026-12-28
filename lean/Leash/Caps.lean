import Leash.Changes

/-!
# Caps

How much can be spent, by whom, over how long, and how much can be lost to stolen keys or to a quantum computer.
-/

namespace Leash

/-- Everything committed in epoch `x` by the keys at or below `u`. -/
def State.total (w : State) (u x : Nat) : Nat :=
  Leash.total w.tree.node w.tree.size (fun v => w.own v x) u

/-- **Cap safety.** In every reachable state, for every node and every epoch, the node and everything
under it have committed no more than the largest cap that was in force for it in that epoch.
It makes no difference how large the caps of its children are, or whether nodes are added or stopped, money is given back or
limits change. -/
theorem cap_holds {w : State} (hw : Reachable w) {u : Nat} (hu : u < w.tree.size) (x : Nat) :
    w.total u x ≤ w.peak u x := (hw.inv (Nat.le_refl _)).past u x hu

/-! ### When the cap was not touched -/

theorem next_epoch {w w' : State} {now : Nat} {op : Op} (h : w.next now op = some w') :
    w'.epoch = w.tree.epochAt now ∧ w.epoch ≤ w'.epoch := by
  obtain ⟨ht, t, hs, rfl⟩ := next_some h
  have he : t.epochAt now = w.tree.epochAt now := by simp [Tree.epochAt, (step_settings hs).1]
  refine ⟨he, ?_⟩
  show w.tree.epochAt w.time ≤ t.epochAt now
  rw [he]; exact epochAt_mono ht

theorem step_cap {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') {u : Nat}
    (hu : u < t.size) (hno : ∀ s c f x, op ≠ .setLimits s u c f x) : (t'.node u).cap = (t.node u).cap := by
  rcases step_limits h hu with h1 | ⟨s, hs, _, _⟩
  · exact h1.1
  · cases op with
    | setLimits s' v c f x =>
      have huv : u ≠ v := fun hh => hno s' c f x (by rw [hh])
      exact ((setLimits_old h u).2.2.2.2.2 huv).1
    | setAuthority s' v cl =>
      obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
      subst ht; simp only
      by_cases huv : u = v
      · subst huv; rw [upd_same]
      · rw [upd_other _ _ huv]
    | restrictPayees s' v on =>
      obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
      subst ht; simp only
      by_cases huv : u = v
      · subst huv; rw [upd_same]
      · rw [upd_other _ _ huv]
    | allowPayee s' v m ok =>
      obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl
      subst ht; rfl
    | addNode s' p c f x cl => exact (addNode_old h (by omega)).2.1
    | withdraw a => simp only [Tree.step] at h; split at h <;> cases h; rfl
    | stopNode s' v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; exact doStop_cap _ _ _ _
    | pay v m a => exact config_cap (spend_config h u)
    | reserve v m a expiry =>
      obtain ⟨t1, h1, ht⟩ := step_reserve_some h; subst ht; exact config_cap (spend_config h1 u)
    | deposit a => cases hs
    | stopWithSecret v => cases hs
    | claim i q => cases hs
    | release i ok => cases hs

theorem run_size {w w' : State} {ops : List (Nat × Op)} (hr : Run w ops w') :
    w.tree.size ≤ w'.tree.size := by
  induction hr with
  | nil => exact Nat.le_refl _
  | cons hn _ ih =>
    obtain ⟨_, t, hs, rfl⟩ := next_some hn
    exact Nat.le_trans (step_settings hs).2.2.2 ih

theorem peak_run {w w' : State} {ops : List (Nat × Op)} (hr : Run w ops w') {u : Nat}
    (hu : u < w.tree.size) (hno : ∀ p, p ∈ ops → ∀ s c f x, p.2 ≠ .setLimits s u c f x) (x : Nat) :
    w'.peak u x ≤ max (w.peak u x) (w.tree.node u).cap ∧ (w'.tree.node u).cap = (w.tree.node u).cap := by
  induction hr with
  | nil => exact ⟨Nat.le_max_left _ _, rfl⟩
  | @cons w w1 w2 now op rest hn hr ih =>
    obtain ⟨_, t, hs, rfl⟩ := next_some hn
    have hcap := step_cap hs hu (hno (now, op) List.mem_cons_self)
    have := ih (Nat.lt_of_lt_of_le hu (step_settings hs).2.2.2)
      (fun p hp => hno p (List.mem_cons_of_mem _ hp))
    refine ⟨Nat.le_trans this.1 ?_, this.2.trans hcap⟩
    simp only [hcap]
    have : w.peakAfter (w.tree.epochAt now) t u x ≤ max (w.peak u x) (w.tree.node u).cap := by
      simp only [State.peakAfter]
      split
      · rw [hcap]; omega
      · exact Nat.le_max_left _ _
    omega

theorem peak_future_run {w w' : State} {ops : List (Nat × Op)} (hr : Run w ops w')
    (h : ∀ u x, w.epoch < x → w.peak u x = 0) : ∀ u x, w'.epoch < x → w'.peak u x = 0 := by
  induction hr with
  | nil => exact h
  | @cons w w1 w2 now op rest hn hr ih =>
    apply ih
    intro u x hx
    have he := next_epoch hn
    obtain ⟨_, t, hs, rfl⟩ := next_some hn
    have h1 : x ≠ w.tree.epochAt now := by omega
    show w.peakAfter (w.tree.epochAt now) t u x = 0
    simp only [State.peakAfter, h1, ite_false]
    exact h u x (by omega)

theorem Reachable.peak_future {w : State} (hw : Reachable w) {u x : Nat} (hx : w.epoch < x) :
    w.peak u x = 0 := by
  obtain ⟨p, d, m, c, y, q, now, ops, hr⟩ := hw
  exact peak_future_run hr (fun _ _ _ => rfl) u x hx

/-- **Cap safety, plain version.** If nobody changes `u`'s limits from state `w` on, then in every later
epoch `u` and everything under it commit at most `u`'s cap. -/
theorem cap_holds_fixed {w w' : State} (hw : Reachable w) {ops : List (Nat × Op)} (hr : Run w ops w')
    {u : Nat} (hu : u < w.tree.size) (hno : ∀ p, p ∈ ops → ∀ s c f x, p.2 ≠ .setLimits s u c f x)
    {x : Nat} (hx : w.epoch < x) : w'.total u x ≤ (w.tree.node u).cap := by
  have h1 := cap_holds (hw.run hr) (Nat.lt_of_lt_of_le hu (run_size hr)) x
  have h2 := (peak_run hr hu hno x).1
  rw [hw.peak_future hx] at h2
  omega

/-! ### Any stretch of time -/

/-- A stretch of `d` seconds touches at most `d / L + 2` epochs. -/
theorem epochs_touched {L a b : Nat} (hL : 0 < L) (hab : a ≤ b) : b / L - a / L + 1 ≤ (b - a) / L + 2 := by
  have h1 : a < (a / L + 1) * L := by
    rw [Nat.add_mul, Nat.one_mul, Nat.mul_comm]; exact Nat.lt_mul_div_succ a hL
  have h2 : b - a < ((b - a) / L + 1) * L := by
    rw [Nat.add_mul, Nat.one_mul, Nat.mul_comm]; exact Nat.lt_mul_div_succ (b - a) hL
  have h3 : b < (a / L + (b - a) / L + 2) * L := by
    have e1 : (a / L + (b - a) / L + 2) * L = (a / L + 1) * L + ((b - a) / L + 1) * L := by
      rw [← Nat.add_mul]; congr 1; omega
    omega
  have h4 : b / L < a / L + (b - a) / L + 2 := (Nat.div_lt_iff_lt_mul hL).2 h3
  clear h1 h2 h3
  generalize b / L = p at *
  generalize a / L = q at *
  generalize (b - a) / L = r at *
  omega

/-- **Loss bound over time.** From second `a` to second `b`, a node and everything under it commit at
most `((b - a) / period + 2) * C`, where `C` bounds its cap in the epochs touched. For any window no
longer than one period that is `3 * C` by this formula and `2 * C` by `window_one_period`. -/
theorem loss_over_time {w : State} (hw : Reachable w) {u : Nat} (hu : u < w.tree.size) {a b C : Nat}
    (hL : 0 < w.tree.period) (hab : a ≤ b)
    (hC : ∀ x, w.tree.epochAt a ≤ x → x ≤ w.tree.epochAt b → w.peak u x ≤ C) :
    sum (w.tree.epochAt b - w.tree.epochAt a + 1) (fun i => w.total u (w.tree.epochAt a + i))
      ≤ ((b - a) / w.tree.period + 2) * C := by
  have h1 : sum (w.tree.epochAt b - w.tree.epochAt a + 1) (fun i => w.total u (w.tree.epochAt a + i))
      ≤ (w.tree.epochAt b - w.tree.epochAt a + 1) * C := by
    apply sum_le_const
    intro i hi
    have hle := epochAt_mono (t := w.tree) hab
    exact Nat.le_trans (cap_holds hw hu _) (hC _ (by omega) (by omega))
  exact Nat.le_trans h1 (Nat.mul_le_mul_right C (epochs_touched hL hab))

/-- A window shorter than one period touches at most two epochs. -/
theorem window_one_period {L a b : Nat} (hL : 0 < L) (hab : a ≤ b) (hlt : b - a < L) :
    b / L - a / L + 1 ≤ 2 := by
  have h1 : a < (a / L + 1) * L := by
    rw [Nat.add_mul, Nat.one_mul, Nat.mul_comm]; exact Nat.lt_mul_div_succ a hL
  have h3 : b < (a / L + 2) * L := by
    have e1 : (a / L + 2) * L = (a / L + 1) * L + L := by rw [Nat.add_mul, Nat.add_mul]; omega
    omega
  have h4 : b / L < a / L + 2 := (Nat.div_lt_iff_lt_mul hL).2 h3
  clear h1 h3
  generalize b / L = p at *
  generalize a / L = q at *
  omega

/-- **Two caps at worst.** In any window shorter than one period, whatever its alignment, a node and
everything under it commit at most twice the cap. `Examples.lean` shows that this is tight. -/
theorem loss_in_window {w : State} (hw : Reachable w) {u : Nat} (hu : u < w.tree.size) {a b C : Nat}
    (hab : a ≤ b) (hlt : b - a < w.tree.period)
    (hC : ∀ x, w.tree.epochAt a ≤ x → x ≤ w.tree.epochAt b → w.peak u x ≤ C) :
    sum (w.tree.epochAt b - w.tree.epochAt a + 1) (fun i => w.total u (w.tree.epochAt a + i)) ≤ 2 * C := by
  have h1 : sum (w.tree.epochAt b - w.tree.epochAt a + 1) (fun i => w.total u (w.tree.epochAt a + i))
      ≤ (w.tree.epochAt b - w.tree.epochAt a + 1) * C := by
    apply sum_le_const
    intro i hi
    have hle := epochAt_mono (t := w.tree) hab
    exact Nat.le_trans (cap_holds hw hu _) (hC _ (by omega) (by omega))
  exact Nat.le_trans h1 (Nat.mul_le_mul_right C (window_one_period (by omega) hab hlt))

/-! ### Stolen keys -/

/-- `v` is at or below one of the nodes in `K`. -/
def belowAny (f : Nat → Node) (K : List Nat) (v : Nat) : Bool := K.any (fun k => under f k v)

/-- **Containment.** If the keys of a set `K` of nodes are stolen, these nodes and all nodes
added below them together commit at most the sum of the caps of `K` in any epoch. -/
theorem containment {w : State} (hw : Reachable w) (K : List Nat) (hK : ∀ k, k ∈ K → k < w.tree.size)
    (x : Nat) : sum w.tree.size (fun v => if belowAny w.tree.node K v then w.own v x else 0)
      ≤ (K.map (fun k => w.peak k x)).sum := by
  induction K with
  | nil => simp [belowAny, sum_const_zero]
  | cons k K ih =>
    have h1 := cap_holds hw (hK k List.mem_cons_self) x
    have h2 := ih (fun j hj => hK j (List.mem_cons_of_mem _ hj))
    have h3 : sum w.tree.size (fun v => if belowAny w.tree.node (k :: K) v then w.own v x else 0)
        ≤ sum w.tree.size (fun v => (if under w.tree.node k v then w.own v x else 0)
          + (if belowAny w.tree.node K v then w.own v x else 0)) := by
      apply sum_le
      intro v _
      cases hk : under w.tree.node k v with
      | true => simp [belowAny, List.any_cons, hk]
      | false => simp [belowAny, List.any_cons, hk]
    rw [sum_add] at h3
    simp only [List.map_cons, List.sum_cons]
    have h4 : w.total k x = sum w.tree.size (fun v => if under w.tree.node k v then w.own v x else 0) := rfl
    omega

/-! ### Quantum exposure -/

/-- A node with a classical key and no classical key above it. -/
def topClassical (f : Nat → Node) (n : Nat) (k : Nat) : Bool :=
  (f k).classical && (List.range n).all (fun j => !(under f j k && (f j).classical && j != k))

/-- **Quantum exposure**: the caps of the topmost classical nodes, added up. -/
def exposure (f : Nat → Node) (n : Nat) (cap : Nat → Nat) : Nat :=
  (((List.range n).filter (topClassical f n)).map cap).sum

theorem top_exists {f : Nat → Node} {n : Nat} {c v : Nat} (hv : v < n) (hc : (f c).classical = true)
    (hu : under f c v = true) : ∃ k, k < n ∧ topClassical f n k = true ∧ under f k v = true := by
  induction c using Nat.strongRecOn with
  | _ c ih =>
    have hcn : c < n := Nat.lt_of_le_of_lt (under_le hu) hv
    cases ht : topClassical f n c with
    | true => exact ⟨c, hcn, ht, hu⟩
    | false =>
      simp only [topClassical, hc, Bool.true_and] at ht
      rw [List.all_eq_false] at ht
      obtain ⟨j, _, hj⟩ := ht
      simp at hj
      obtain ⟨⟨h1, h2⟩, h3⟩ := hj
      have hlt : j < c := by have := under_le h1; omega
      exact ih j hlt h2 (under_trans h1 hu)

/-- **Quantum containment.** Suppose every classical signature can be forged. Everything that can then be
committed in an epoch, by classical nodes and by any node below them, is at most the
quantum exposure of the tree. Post-quantum nodes with no classical node above them lose nothing. -/
theorem quantum_containment {w : State} (hw : Reachable w) (x : Nat) :
    sum w.tree.size (fun v =>
      if (List.range w.tree.size).any (fun c => (w.tree.node c).classical && under w.tree.node c v)
      then w.own v x else 0) ≤ exposure w.tree.node w.tree.size (fun k => w.peak k x) := by
  have h1 := containment hw ((List.range w.tree.size).filter (topClassical w.tree.node w.tree.size))
    (fun k hk => by simpa using (List.mem_filter.1 hk).1) x
  refine Nat.le_trans (sum_le ?_) h1
  intro v hv
  cases ha : (List.range w.tree.size).any (fun c => (w.tree.node c).classical && under w.tree.node c v) with
  | false => simp
  | true =>
    rw [List.any_eq_true] at ha
    obtain ⟨c, _, hc⟩ := ha
    simp only [Bool.and_eq_true] at hc
    obtain ⟨k, hkn, hk1, hk2⟩ := top_exists hv hc.1 hc.2
    have : belowAny w.tree.node ((List.range w.tree.size).filter (topClassical w.tree.node w.tree.size)) v = true := by
      rw [belowAny, List.any_eq_true]
      exact ⟨k, List.mem_filter.2 ⟨by simpa using hkn, hk1⟩, hk2⟩
    simp [this]

/-- What is always true about key kinds: the root is never classical, and a post-quantum-only tree has
no classical node at all. -/
def KindsOk (t : Tree) : Prop :=
  (t.node 0).classical = false ∧ (t.pqOnly = true → ∀ u, u < t.size → (t.node u).classical = false)

theorem kinds_step {t t' : Tree} {now : Nat} {op : Op} (h : t.step now op = some t') (hpos : 0 < t.size)
    (hk : KindsOk t) : KindsOk t' := by
  have hset := step_settings h
  have old : ∀ u, u < t.size → (t.node u).classical = false →
      (∀ s v, op = .setAuthority s v true → u ≠ v) → (t'.node u).classical = false := by
    intro u hu hc hno
    rcases step_limits h hu with h1 | ⟨s, hs, _, _⟩
    · rw [h1.2.2.2.2.1]; exact hc
    · cases op with
      | setAuthority s' v cl =>
        obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl
        subst ht; simp only
        by_cases huv : u = v
        · subst huv; rw [upd_same]; simp only
          cases cl with
          | false => rfl
          | true => exact absurd rfl (hno s' u rfl)
        · rw [upd_other _ _ huv]; exact hc
      | setLimits s' v c f x => rw [(setLimits_old h u).2.2.2.1]; exact hc
      | restrictPayees s' v on =>
        obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl
        subst ht; simp only
        by_cases huv : u = v
        · subst huv; rw [upd_same]; exact hc
        · rw [upd_other _ _ huv]; exact hc
      | allowPayee s' v m ok => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl; subst ht; exact hc
      | addNode s' p c f x cl => rw [(addNode_old h (show u ≠ t.size by omega)).2.2.2.2.2.2.1]; exact hc
      | withdraw a => simp only [Tree.step] at h; split at h <;> cases h; exact hc
      | stopNode s' v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; rw [(doStop_rest _ _ _ _).2.2.1]; exact hc
      | pay v m a => rw [config_classical (spend_config h u)]; exact hc
      | reserve v m a expiry =>
        obtain ⟨t1, h1, ht⟩ := step_reserve_some h; subst ht
        rw [show ({ t1 with reservationCount := _, reservation := _ } : Tree).node u = t1.node u from rfl,
          config_classical (spend_config h1 u)]; exact hc
      | deposit a => cases hs
      | stopWithSecret v => cases hs
      | claim i q => cases hs
      | release i ok => cases hs
  constructor
  · apply old 0 hpos hk.1
    intro s v ho hv
    subst ho; subst hv
    have := ((step_flag_some h).1 _ _ _ rfl).2.2.2.1 rfl
    exact this.2 rfl
  · intro hq u hu
    have hq' : t.pqOnly = true := by rw [← hset.2.2.1]; exact hq
    by_cases hun : u < t.size
    · apply old u hun (hk.2 hq' u hun)
      intro s v ho _
      subst ho
      have := (((step_flag_some h).1 _ _ _ rfl).2.2.2.1 rfl).1
      rw [hq'] at this; cases this
    · cases op with
      | addNode s p c f x cl =>
        have hnew := addNode_new h
        have hsz : t'.size = t.size + 1 := by obtain ⟨_, g, _, ht⟩ := addNode_some h; subst ht; rfl
        have : u = t.size := by omega
        subst this
        rw [hnew]
        show cl = false
        cases cl with
        | false => rfl
        | true => have := (addNode_some h).1.2.2.2.2.2.2.2 rfl; rw [hq'] at this; cases this
      | deposit a => simp only [Tree.step] at h; cases h; exact absurd hu hun
      | withdraw a => simp only [Tree.step] at h; split at h <;> cases h; exact absurd hu hun
      | setLimits s v c f x =>
        by_cases h0 : v = 0
        · subst h0; obtain ⟨_, _, _, ht⟩ := setLimits_root_some h; subst ht; exact absurd hu hun
        · obtain ⟨_, g, r, _, _, ht⟩ := setLimits_some h0 h; subst ht; exact absurd hu hun
      | setAuthority s v cl => obtain ⟨_, _, _, _, ht⟩ := (step_flag_some h).1 _ _ _ rfl; subst ht; exact absurd hu hun
      | restrictPayees s v on => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.1 _ _ _ rfl; subst ht; exact absurd hu hun
      | allowPayee s v m ok => obtain ⟨_, _, _, ht⟩ := (step_flag_some h).2.2 _ _ _ _ rfl; subst ht; exact absurd hu hun
      | stopNode s v => obtain ⟨_, ht⟩ := step_stopNode_some h; subst ht; exact absurd hu hun
      | stopWithSecret v => obtain ⟨_, ht⟩ := step_stopWithSecret_some h; subst ht; exact absurd hu hun
      | pay v m a => rw [(spend_rest h).1] at hu; exact absurd hu hun
      | reserve v m a expiry =>
        obtain ⟨t1, h1, ht⟩ := step_reserve_some h; subst ht
        rw [show ({ t1 with reservationCount := _, reservation := _ } : Tree).size = t1.size from rfl, (spend_rest h1).1] at hu
        exact absurd hu hun
      | claim i q => obtain ⟨_, ht⟩ := step_claim_some h; subst ht; exact absurd hu hun
      | release i ok => obtain ⟨_, ht⟩ := step_release_some h; subst ht; exact absurd hu hun

theorem Reachable.kinds {w : State} (hw : Reachable w) : KindsOk w.tree := by
  obtain ⟨p, d, m, c, y, q, now, ops, hr⟩ := hw
  have h0 : KindsOk (State.start p d m c y q now).tree :=
    ⟨rfl, fun _ u hu => by
      have : u < 1 := hu
      have : u = 0 := by omega
      subst this; rfl⟩
  have hp0 : 0 < (State.start p d m c y q now).tree.size := Nat.one_pos
  generalize State.start p d m c y q now = w0 at hr h0 hp0
  induction hr with
  | nil => exact h0
  | cons hn _ ih =>
    obtain ⟨_, t, hs, rfl⟩ := next_some hn
    exact ih (kinds_step hs hp0 h0) (Nat.lt_of_lt_of_le hp0 (step_settings hs).2.2.2)

/-- **A post-quantum-only tree has zero quantum exposure.** -/
theorem pq_only_exposure {w : State} (hw : Reachable w) (hq : w.tree.pqOnly = true) (cap : Nat → Nat) :
    exposure w.tree.node w.tree.size cap = 0 := by
  have : (List.range w.tree.size).filter (topClassical w.tree.node w.tree.size) = [] := by
    rw [List.filter_eq_nil_iff]
    intro k hk
    have := hw.kinds.2 hq k (by simpa using hk)
    simp [topClassical, this]
  simp [exposure, this]

end Leash
