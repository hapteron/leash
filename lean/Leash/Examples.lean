import Leash.Permissions

/-!
# Examples

Small concrete runs, checked by the kernel. They show that the bounds are tight, that the theorems are
not about an empty set of states, and why some of the rules are the way they are.
-/

namespace Leash.Examples

open Leash

/-- Run a list of requests. -/
def runAll : List (Nat × Op) → State → Option State
  | [], w => some w
  | (now, op) :: rest, w => (w.next now op).bind (runAll rest)

theorem runAll_run {ops : List (Nat × Op)} {w w' : State} (h : runAll ops w = some w') : Run w ops w' := by
  induction ops generalizing w with
  | nil => simp only [runAll, Option.some.injEq] at h; subst h; exact .nil _
  | cons x rest ih =>
    obtain ⟨now, op⟩ := x
    simp only [runAll] at h
    cases hn : w.next now op with
    | none => rw [hn] at h; cases h
    | some w1 => rw [hn] at h; exact .cons hn (ih h)

/-- Epochs of 10 seconds, root cap 100, classical keys allowed. -/
def w0 : State := State.start 10 4 50 100 1000 false 0

def accepted (ops : List (Nat × Op)) : Bool := (runAll ops w0).isSome

/-! ### The window bound is tight -/

/-- Spend the whole cap in the last second of one epoch and again in the first second of the next. -/
def twoEpochs : List (Nat × Op) := [(9, .deposit 500), (9, .pay 0 7 100), (10, .pay 0 7 100)]

/-- **Twice the cap within two seconds really can happen**, so `loss_in_window` cannot be improved
without changing the mechanism. -/
theorem two_caps_happen : ∃ w, Run w0 twoEpochs w ∧ w.total 0 0 + w.total 0 1 = 2 * 100 := by
  have h : ((runAll twoEpochs w0).map fun w => w.total 0 0 + w.total 0 1) = some 200 := by decide +kernel
  cases hg : runAll twoEpochs w0 with
  | none => rw [hg] at h; cases h
  | some w => rw [hg] at h; exact ⟨w, runAll_run hg, by simpa using h⟩

/-! ### Caps that add up to more than the parent has -/

/-- Two agents, each allowed the whole budget of 100. Agent 1 is guaranteed 30, agent 2 nothing. -/
def twoAgents : List (Nat × Op) :=
  [(1, .deposit 500), (1, .addNode 0 0 100 30 1000 false), (1, .addNode 0 0 100 0 1000 false)]

/-- Agent 2 may use the shared 70 but not a unit of agent 1's 30. -/
example : accepted (twoAgents ++ [(2, .pay 2 7 70)]) = true := by decide +kernel
example : accepted (twoAgents ++ [(2, .pay 2 7 71)]) = false := by decide +kernel

/-- After agent 2 has emptied the pool, agent 1 can spend its 30, and not 31: the floor is exactly what
is guaranteed. -/
example : accepted (twoAgents ++ [(2, .pay 2 7 70), (3, .pay 1 7 30)]) = true := by decide +kernel
example : accepted (twoAgents ++ [(2, .pay 2 7 70), (3, .pay 1 7 31)]) = false := by decide +kernel

/-- If agent 2 spends nothing, agent 1 may use the whole budget. -/
example : accepted (twoAgents ++ [(3, .pay 1 7 100)]) = true := by decide +kernel

/-- The state behind the example satisfies the hypothesis of `floor_cannot_be_taken`. -/
example : ((runAll twoAgents w0).map fun w => decide (use w.tree.node 0 0 ≤ w.tree.fundsAt 0)) = some true := by
  decide +kernel

/-! ### Why a freed floor waits for the next epoch -/

/-- One agent with cap and floor 40, which it spends at once. -/
def oneAgent : List (Nat × Op) := [(1, .deposit 500), (1, .addNode 0 0 40 40 1000 false), (2, .pay 1 7 40)]

/-- A simpler rule that would be wrong: give the floor back to the parent the moment the child is stopped. -/
def stopAndFreeFloor (t : Tree) (v : Nat) : Tree :=
  let p := (t.node v).parent
  let f := upd t.node p { t.node p with
    childFloors := (t.node p).childFloors - (t.node v).floor
    used := (t.node p).used - (t.node v).floor }
  { t with node := upd f v { f v with stopped := true } }

/-- With that rule the tree spends 140 in an epoch whose cap is 100. -/
example : ((runAll oneAgent w0).bind fun w => (stopAndFreeFloor w.tree 1).step 3 (.pay 0 7 100)).isSome = true := by
  decide +kernel
example : ((runAll oneAgent w0).map fun w => w.total 0 0) = some 40 := by decide +kernel

/-- With the real rule the root can still spend 60 in this epoch, and not one unit more. -/
example : accepted (oneAgent ++ [(3, .stopWithSecret 1), (3, .pay 0 7 60)]) = true := by decide +kernel
example : accepted (oneAgent ++ [(3, .stopWithSecret 1), (3, .pay 0 7 61)]) = false := by decide +kernel
/-- From the next epoch on it has the full 100 again. -/
example : accepted (oneAgent ++ [(3, .stopWithSecret 1), (10, .pay 0 7 100)]) = true := by decide +kernel

/-! ### Reservations -/

/-- Reserve 90, use 20, release: the agent can spend the other 80 in the same epoch. -/
example : accepted [(1, .deposit 500), (1, .reserve 0 7 90 5), (2, .claim 0 20), (6, .release 0 false),
  (7, .pay 0 7 80)] = true := by decide +kernel
example : accepted [(1, .deposit 500), (1, .reserve 0 7 90 5), (2, .claim 0 20), (6, .release 0 false),
  (7, .pay 0 7 81)] = false := by decide +kernel
/-- A reservation may last 50 seconds here, and not 51. -/
example : accepted [(1, .deposit 500), (1, .reserve 0 7 90 51)] = true := by decide +kernel
example : accepted [(1, .deposit 500), (1, .reserve 0 7 90 52)] = false := by decide +kernel
/-- Too early without the payee's agreement. -/
example : accepted [(1, .deposit 500), (1, .reserve 0 7 90 5), (4, .release 0 false)] = false := by
  decide +kernel
/-- Stopping a node does not take away what it has reserved for a payee. -/
example : accepted [(1, .deposit 500), (1, .addNode 0 0 50 0 1000 false), (1, .reserve 1 7 50 5), (2, .stopWithSecret 1),
  (3, .claim 0 50)] = true := by decide +kernel

/-! ### Quantum exposure -/

/-- A classical agent with cap 5 that adds a post-quantum node below itself, next to a post-quantum agent with cap
50. Forging classical signatures gives 5 per epoch here, not 55 and not 100. -/
def mixed : List (Nat × Op) :=
  [(1, .deposit 500), (1, .addNode 0 0 5 0 1000 true), (1, .addNode 1 1 5 0 1000 false),
   (1, .addNode 0 0 50 0 1000 false)]

example : ((runAll mixed w0).map fun w =>
    exposure w.tree.node w.tree.size (fun k => (w.tree.node k).cap)) = some 5 := by decide +kernel

/-- A post-quantum-only tree refuses the classical key in the first place. -/
example : (runAll mixed (State.start 10 4 50 100 1000 true 0)).isSome = false := by decide +kernel

end Leash.Examples
