import Leash.Always

/-!
# How the contract computes a payment

The rules say what a payment does with three walks to the root: every node has to be active, every node has to allow the payee,
and then the budgets are charged. For each node they use the cap, the floor and what was used.

The contract does it with less, and this file shows that the result is the same:

1. `oneWalk`: one walk checks and charges (`Tree.spendOnce_eq`).
2. `Left`: a node stores what is left of its cap and what is left of its floor. A payment needs only these two numbers, not the
   limits themselves (`leftWalk_eq`), and what was used can be computed from them at any time (`Node.usedOf_left`).
3. Both numbers lie in one word. Taking from one never borrows from the other (`word_take`).

It also shows when a request does not concern the node above: if the floor stays the same (`setLimits_same_floor`).
-/

namespace Leash

variable {f : Nat → Node}

/-! ## One walk -/

/-- One walk from `v` to the root. Every node has to pass the check `ok`. As long as something is left to charge, the node is
charged as in `charge`. -/
def oneWalk (limit e : Nat) (ok : Nat → Bool) (f : Nat → Node) (v a : Nat) : Option (Nat → Node) :=
  if ok v = false then none
  else if a = 0 then
    if v = 0 then some f
    else if _h : (f v).parent < v then oneWalk limit e ok f (f v).parent 0
    else none
  else if use f e v + a ≤ (f v).cap then
    if v = 0 then (if use f e v + a ≤ limit then some (setUse f e v (use f e v + a)) else none)
    else if _h : (f v).parent < v then
      oneWalk limit e ok (setUse f e v (use f e v + a)) (f v).parent
        ((f v).cost (use f e v + a) - (f v).cost (use f e v))
    else none
  else none
termination_by v

theorem pathAll_bad (p : Nat → Bool) {v : Nat} (h0 : v ≠ 0) (h : ¬ (f v).parent < v) : pathAll f p v = false := by
  rw [pathAll]; simp [h0, h]

/-- For every tree, also for one that the contract could never build, one walk does what the check of the whole path and `charge`
do one after the other. -/
theorem oneWalk_eq (limit e : Nat) (ok : Nat → Bool) (f : Nat → Node) (v a : Nat) :
    oneWalk limit e ok f v a = if pathAll f ok v = true then charge limit e f v a else none := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [oneWalk]
    cases hok : ok v with
    | false =>
      have : pathAll f ok v = false := by
        cases h : pathAll f ok v with
        | false => rfl
        | true => rw [pathAll_self h] at hok; cases hok
      simp [this]
    | true =>
      by_cases h0 : v = 0
      · subst h0
        rw [pathAll_zero, hok, charge_eq]
        by_cases ha : a = 0 <;> simp [ha]
      · by_cases hp : (f v).parent < v
        · rw [pathAll_step ok h0 hp, hok, Bool.true_and]
          by_cases ha : a = 0
          · subst ha
            simp only [h0, hp, ih _ hp f 0, charge_zero]
            simp
          · rw [charge_eq]
            by_cases hc : use f e v + a ≤ (f v).cap
            · have hpath : pathAll (setUse f e v (use f e v + a)) ok (f v).parent = pathAll f ok (f v).parent :=
                pathAll_congr (fun c _ => config_parent (setUse_config f e v _ c)) (fun _ _ => rfl)
              simp only [ha, h0, hp, hc, ih _ hp, hpath]
              simp
            · simp [ha, hc]
        · rw [pathAll_bad ok h0 hp]
          by_cases ha : a = 0
          · simp [ha, h0, hp]
          · by_cases hc : use f e v + a ≤ (f v).cap <;> simp [ha, h0, hp, hc]

theorem pathAll_and (p q : Nat → Bool) (v : Nat) :
    pathAll f (fun u => p u && q u) v = (pathAll f p v && pathAll f q v) := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    by_cases h0 : v = 0
    · subst h0; simp [pathAll_zero]
    · by_cases hp : (f v).parent < v
      · rw [pathAll_step _ h0 hp, pathAll_step _ h0 hp, pathAll_step _ h0 hp, ih _ hp]
        cases p v <;> cases q v <;> simp
      · simp [pathAll_bad _ h0 hp]

/-- What every node on the way up is asked: it is not stopped and not expired, and it allows the payee. -/
def Tree.passes (t : Tree) (now payee u : Nat) : Bool :=
  (!(t.node u).stopped && decide (now < (t.node u).expiry)) && (!(t.node u).restricted || t.allowed u payee)

/-- A payment in one walk. -/
def Tree.spendOnce (t : Tree) (now v payee a : Nat) : Option Tree :=
  let e := t.epochAt now
  if v < t.size ∧ 0 < a ∧ a ≤ t.free then
    match oneWalk (t.fundsAt e) e (t.passes now payee) t.node v a with
    | some f => some { t with node := f, free := t.free - a, funds := t.fundsAt e, fundsEpoch := e }
    | none => none
  else none

/-- **One walk is enough**: for every tree, time, payee and amount, the payment in one walk is the payment of the rules. -/
theorem Tree.spendOnce_eq (t : Tree) (now v payee a : Nat) : t.spendOnce now v payee a = t.spend now v payee a := by
  unfold spendOnce spend
  simp only [oneWalk_eq]
  have h : pathAll t.node (t.passes now payee) v = (t.active now v && t.payeeAllowed v payee) := pathAll_and _ _ v
  rw [h]
  by_cases h1 : v < t.size ∧ 0 < a ∧ a ≤ t.free
  · cases ha : t.active now v <;> cases hb : t.payeeAllowed v payee <;> simp [h1] <;>
      cases charge (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v a <;> rfl
  · have h2 : ¬ (v < t.size ∧ 0 < a ∧ a ≤ t.free ∧ t.active now v = true ∧ t.payeeAllowed v payee = true) :=
      fun h => h1 ⟨h.1, h.2.1, h.2.2.1⟩
    simp [h1, h2]

/-! ## What is left, instead of the limits -/

/-- What a payment has to know about a node in this epoch. -/
structure Left where
  /-- what is left of the cap -/
  cap : Nat
  /-- what is left of the floor -/
  floor : Nat
  deriving DecidableEq

/-- What is left of a node's limits when `x` was used. More than the cap can be used if the cap was lowered afterwards. Then nothing
is left of it, and the second number is the excess, so that nothing is forgotten. -/
def Node.left (n : Node) (x : Nat) : Left := if x < n.cap then ⟨n.cap - x, n.floor - x⟩ else ⟨0, x - n.cap⟩

/-- What was used, computed from what is left. -/
def Node.usedOf (n : Node) (l : Left) : Nat := if l.cap = 0 then n.cap + l.floor else n.cap - l.cap

/-- Nothing is lost by storing what is left. -/
theorem Node.usedOf_left (n : Node) (x : Nat) : n.usedOf (n.left x) = x := by
  by_cases h : x < n.cap
  · have h1 : ¬ n.cap - x = 0 := by omega
    simp [usedOf, left, h, h1]; omega
  · simp [usedOf, left, h]; omega

/-- A payment of `a`: what is left afterwards, and how much of it counts for the node above. -/
def Left.take (l : Left) (a : Nat) : Option (Left × Nat) :=
  if a ≤ l.cap then some (⟨l.cap - a, l.floor - a⟩, a - l.floor) else none

/-- For every node whose floor is not above its cap, this is the step of `charge`. -/
theorem Left.take_eq (n : Node) (hf : n.floor ≤ n.cap) (x : Nat) {a : Nat} (ha : 0 < a) :
    (n.left x).take a = if x + a ≤ n.cap then some (n.left (x + a), n.cost (x + a) - n.cost x) else none := by
  unfold Left.take Node.left Node.cost
  by_cases h1 : x < n.cap
  · by_cases h2 : x + a ≤ n.cap
    · have h3 : a ≤ n.cap - x := by omega
      by_cases h4 : x + a < n.cap
      · simp only [h1, h2, h3, h4, ite_true, Option.some.injEq, Prod.mk.injEq, Left.mk.injEq]
        omega
      · simp only [h1, h2, h3, h4, ite_true, ite_false, Option.some.injEq, Prod.mk.injEq, Left.mk.injEq]
        omega
    · have h3 : ¬ a ≤ n.cap - x := by omega
      simp [h1, h2, h3]
  · have h2 : ¬ x + a ≤ n.cap := by omega
    have h3 : ¬ a = 0 := by omega
    simp [h1, h2, h3]

/-- This is why the contract refuses every floor above the cap: with one, the two numbers would not be enough. -/
theorem Left.take_needs_floor_le_cap : ∃ n : Node, ∃ x a, 0 < a ∧
    (n.left x).take a ≠ if x + a ≤ n.cap then some (n.left (x + a), n.cost (x + a) - n.cost x) else none :=
  ⟨{ blank with cap := 1, floor := 2 }, 0, 1, by decide, by decide⟩

/-- The numbers of all nodes in epoch `e`. -/
def leftOf (f : Nat → Node) (e : Nat) : Nat → Left := fun u => (f u).left (use f e u)

theorem leftOf_setUse (f : Nat → Node) (e v x : Nat) :
    leftOf (setUse f e v x) e = upd (leftOf f e) v ((f v).left x) := by
  funext u
  unfold leftOf
  by_cases h : u = v
  · subst h
    rw [upd_same, use_setUse_same]
    have hc := setUse_config f e u x u
    simp [Node.left, config_cap hc, config_floor hc]
  · rw [upd_other _ _ h, use_setUse_other _ _ _ h, setUse_other _ _ _ h]

/-- The payment on the two numbers alone. It reads the links to the parents and makes the checks, but it needs no cap and no
floor. `spent` is what the root has used, which is compared with the money of the epoch. The contract stores it at the root in place
of the second number: the floor of the root is its cap, so what is left of both is the same. -/
def leftWalk (limit : Nat) (parent : Nat → Nat) (ok : Nat → Bool) (g : Nat → Left) (spent : Nat) (v a : Nat) :
    Option ((Nat → Left) × Nat) :=
  if ok v = false then none
  else if a = 0 then
    if v = 0 then some (g, spent)
    else if _h : parent v < v then leftWalk limit parent ok g spent (parent v) 0
    else none
  else match (g v).take a with
    | none => none
    | some (l, up) =>
      if v = 0 then (if spent + a ≤ limit then some (upd g v l, spent + a) else none)
      else if _h : parent v < v then leftWalk limit parent ok (upd g v l) spent (parent v) up
      else none
termination_by v

/-- **Two numbers are enough**: the payment on them is refused in the same cases as `oneWalk`, and afterwards they are the numbers of
the new tree. The only condition is that no floor is above its cap. -/
theorem leftWalk_eq (limit e : Nat) (ok : Nat → Bool) (f : Nat → Node) (hf : ∀ u, (f u).floor ≤ (f u).cap) (v a : Nat) :
    leftWalk limit (fun u => (f u).parent) ok (leftOf f e) (use f e 0) v a =
      (oneWalk limit e ok f v a).map fun f' => (leftOf f' e, use f' e 0) := by
  induction v using Nat.strongRecOn generalizing f a with
  | _ v ih =>
    rw [leftWalk, oneWalk]
    cases hok : ok v with
    | false => simp
    | true =>
      by_cases ha : a = 0
      · by_cases h0 : v = 0
        · simp [ha, h0]
        · by_cases hp : (f v).parent < v
          · simp [ha, h0, hp, ih _ hp f hf 0]
          · simp [ha, h0, hp]
      · have hstep : (leftOf f e v).take a = _ := Left.take_eq (f v) (hf v) (use f e v) (Nat.pos_of_ne_zero ha)
        rw [hstep]
        by_cases hc : use f e v + a ≤ (f v).cap
        · by_cases h0 : v = 0
          · subst h0
            by_cases hl : use f e 0 + a ≤ limit
            · simp [ha, hc, hl, leftOf_setUse]
            · simp [ha, hc, hl]
          · by_cases hp : (f v).parent < v
            · have hf' : ∀ u, (setUse f e v (use f e v + a) u).floor ≤ (setUse f e v (use f e v + a) u).cap := by
                intro u
                have hc := setUse_config f e v (use f e v + a) u
                rw [config_cap hc, config_floor hc]; exact hf u
              have hpar : (fun u => (setUse f e v (use f e v + a) u).parent) = fun u => (f u).parent := by
                funext u; exact config_parent (setUse_config f e v _ u)
              have h1 := ih _ hp (setUse f e v (use f e v + a)) hf' ((f v).cost (use f e v + a) - (f v).cost (use f e v))
              rw [leftOf_setUse, hpar, use_setUse_other _ _ _ (Ne.symm h0)] at h1
              simp [ha, h0, hp, hc, h1]
            · simp [ha, h0, hp, hc]
        · simp [ha, hc]

/-- What a node can still spend, from the two numbers of the nodes on the way up. -/
def spendableLeft (limit spent : Nat) (parent : Nat → Nat) (g : Nat → Left) (v : Nat) : Nat :=
  if v = 0 then min (g v).cap (limit - spent)
  else if _h : parent v < v then min (g v).cap ((g v).floor + spendableLeft limit spent parent g (parent v))
  else 0
termination_by v

/-- It is what the rules say, also when a cap was lowered below what had been used. -/
theorem spendableLeft_eq (limit e : Nat) (f : Nat → Node) (v : Nat) :
    spendableLeft limit (use f e 0) (fun u => (f u).parent) (leftOf f e) v = spendable limit e f v := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    rw [spendableLeft, spendable]
    by_cases h0 : v = 0
    · subst h0
      by_cases h : ((f 0).sync e).used < (f 0).cap
      · simp [use, leftOf, Node.left, h]; omega
      · simp [use, leftOf, Node.left, h]; omega
    · by_cases hp : (f v).parent < v
      · rw [use] at ih
        by_cases h : ((f v).sync e).used < (f v).cap
        · simp [h0, hp, use, leftOf, Node.left, h, ← ih _ hp]
        · simp [h0, hp, use, leftOf, Node.left, h]; omega
      · simp [h0, hp]

/-! ## Both numbers in one word -/

/-- A word with what is left of the cap in the lowest 80 bits, what is left of the floor in the next 80, and the rest above. -/
def word (cap floor rest : Nat) : Nat := cap + floor * 2 ^ 80 + rest * 2 ^ 160

/-- The two numbers and the rest are found again. -/
theorem word_read {cap floor : Nat} (rest : Nat) (hc : cap < 2 ^ 80) (hf : floor < 2 ^ 80) :
    word cap floor rest % 2 ^ 80 = cap ∧ word cap floor rest / 2 ^ 80 % 2 ^ 80 = floor ∧
      word cap floor rest / 2 ^ 160 = rest := by
  unfold word; omega

/-- Taking `a` from the first number and `c` from the second is one subtraction, and nothing else in the word changes. -/
theorem word_take {cap floor rest a c : Nat} (ha : a ≤ cap) (hc : c ≤ floor) :
    word cap floor rest - (a + c * 2 ^ 80) = word (cap - a) (floor - c) rest := by
  unfold word; omega

/-- At the root, the second number is what was used, and `a` moves from the first to the second. The sum of the two stays the same,
which is the cap. So the second number still has its 80 bits. -/
theorem word_take_root {cap used rest a : Nat} (ha : a ≤ cap) (hs : cap + used < 2 ^ 80) :
    word cap used rest - a + a * 2 ^ 80 = word (cap - a) (used + a) rest ∧ used + a < 2 ^ 80 := by
  unfold word; omega

/-! ## A floor that stays the same -/

/-- **If the floor of a node stays the same, the node above it is not concerned.** The contract does not even look at it then: the
check of the rules cannot fail, nothing is charged or refunded, and the sum of the floors stays as it is. -/
theorem setLimits_same_floor {w : State} (hw : Reachable w) {now s v cap expiry : Nat} (h0 : v ≠ 0) :
    w.tree.step now (.setLimits s v cap (w.tree.node v).floor expiry) =
      if v < w.tree.size ∧ w.tree.mayChange s v = true ∧ w.tree.mayAct now s = true ∧ w.tree.notStopped v = true
          ∧ (w.tree.node v).childFloors ≤ (w.tree.node v).floor ∧ (w.tree.node v).floor ≤ cap then
        some { w.tree with node := upd w.tree.node v { w.tree.node v with cap := cap, expiry := expiry } }
      else none := by
  simp only [Tree.step]
  split
  · rename_i hc
    have hi := (hw.inv (Nat.le_refl _)).shape
    have hs := notStopped_above hi.order hc.1 hc.2.2.2.1 (under_refl v)
    have hlt := hi.order v (by omega) hc.1
    have h1 := hi.floor_counted hc.1 h0 hs
    have h2 := hi.childFloorsLe (w.tree.node v).parent (by omega)
    have h3 : (w.tree.node (w.tree.node v).parent).childFloors - (w.tree.node v).floor + (w.tree.node v).floor
        ≤ (w.tree.node (w.tree.node v).parent).floor := by omega
    simp only [h3, ite_true, Nat.sub_self, charge_zero, refund_zero]
    simp [replaceChildFloor]
  · rfl

end Leash
