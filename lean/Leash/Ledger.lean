import Leash.Total

/-!
# The ledger

A `State` is the contract's state and a ledger that only exists in the proofs. The ledger records
what each node committed in each epoch, the largest cap that was in force, when a node was stopped, and
how many tokens the contract really holds. `Tree.step` never reads it, so it cannot influence
what the contract accepts.
-/

namespace Leash

structure State where
  tree  : Tree
  /-- What node `v` itself committed in epoch `x`: payments, and money in reservations it made. -/
  own   : Nat → Nat → Nat
  /-- The largest cap in force for node `u` during epoch `x`. -/
  peak  : Nat → Nat → Nat
  /-- The epoch in which a node was stopped first. -/
  stoppedAt : Nat → Nat
  /-- Tokens the contract holds. -/
  balance  : Nat
  time  : Nat

def addAt (g : Nat → Nat → Nat) (v e a : Nat) : Nat → Nat → Nat :=
  fun u x => if u = v ∧ x = e then g u x + a else g u x

def subAt (g : Nat → Nat → Nat) (v e a : Nat) : Nat → Nat → Nat :=
  fun u x => if u = v ∧ x = e then g u x - a else g u x

namespace State

def epoch (w : State) : Nat := w.tree.epochAt w.time

def ownAfter (w : State) (e : Nat) : Op → Nat → Nat → Nat
  | .pay v _ a => addAt w.own v e a
  | .reserve v _ a _ _ => addAt w.own v e a
  | .release i _ => subAt w.own (w.tree.reservation i).node (w.tree.reservation i).epoch (w.tree.reservation i).left
  | _ => w.own

def stoppedAfter (w : State) (e : Nat) : Op → Nat → Nat
  | .stopNode _ v => if (w.tree.node v).stopped then w.stoppedAt else upd w.stoppedAt v e
  | .stopWithSecret v => if (w.tree.node v).stopped then w.stoppedAt else upd w.stoppedAt v e
  | _ => w.stoppedAt

def balanceAfter (w : State) : Op → Nat
  | .deposit a => w.balance + a
  | .withdraw a => w.balance - a
  | .pay _ _ a => w.balance - a
  | .claim _ q => w.balance - q
  | _ => w.balance

def peakAfter (w : State) (e : Nat) (t : Tree) : Nat → Nat → Nat :=
  fun u x => if x = e then max (w.peak u x) (max (w.tree.node u).cap (t.node u).cap) else w.peak u x

/-- One accepted request. Block time never runs backwards. -/
def next (w : State) (now : Nat) (op : Op) : Option State :=
  if w.time ≤ now then
    match w.tree.step now op with
    | some t =>
      let e := w.tree.epochAt now
      some { tree := t, own := w.ownAfter e op, peak := w.peakAfter e t, stoppedAt := w.stoppedAfter e op,
             balance := w.balanceAfter op, time := now }
    | none => none
  else none

/-- A fresh tree and an empty ledger. -/
def start (period maxDepth maxTerm cap expiry : Nat) (pqOnly : Bool) (now : Nat) : State where
  tree := Tree.initial period maxDepth maxTerm cap expiry pqOnly
  own := fun _ _ => 0
  peak := fun _ _ => 0
  stoppedAt := fun _ => 0
  balance := 0
  time := now

end State

/-- `w'` follows from `w` by a list of accepted requests, oldest first. -/
inductive Run : State → List (Nat × Op) → State → Prop where
  | nil (w : State) : Run w [] w
  | cons {w w' w'' : State} {now : Nat} {op : Op} {rest : List (Nat × Op)} :
      w.next now op = some w' → Run w' rest w'' → Run w ((now, op) :: rest) w''

/-- Every state the contract can ever be in. -/
def Reachable (w : State) : Prop :=
  ∃ period maxDepth maxTerm cap expiry pqOnly now ops,
    Run (State.start period maxDepth maxTerm cap expiry pqOnly now) ops w

/-! ## What always holds -/

/-- What a node adds to the child floors of its parent: its floor, or nothing once it is stopped. -/
def countedFloor (f : Nat → Node) (c : Nat) : Nat := if (f c).stopped then 0 else (f c).floor

/-- Facts about the tree itself. -/
structure Shape (f : Nat → Node) (n e : Nat) (stoppedAt : Nat → Nat) : Prop where
  pos : 0 < n
  order : Ordered f n
  childFloors : ∀ u, u < n → (f u).childFloors = childSum f n u (countedFloor f)
  childFloorsLe : ∀ u, u < n → (f u).childFloors ≤ (f u).floor
  floorLe : ∀ u, u < n → (f u).floor ≤ (f u).cap
  rootFloor : (f 0).floor = (f 0).cap
  fresh : ∀ u, u < n → (f u).epoch ≤ e
  stoppedLe : ∀ u, u < n → (f u).stopped = true → stoppedAt u ≤ e
  blank : ∀ u, n ≤ u → f u = Leash.blank

/-- Facts about who committed what. -/
structure Spent (f : Nat → Node) (n e : Nat) (own : Nat → Nat → Nat) (stoppedAt : Nat → Nat) : Prop where
  consistent : Consistent f n e (fun v => own v e) stoppedAt 0 0 0
  belowStopped : ∀ c v x, v < n → under f c v = true → (f c).stopped = true → stoppedAt c < x → own v x = 0
  noFuture : ∀ v x, e < x → own v x = 0
  noUnknown : ∀ v x, n ≤ v → own v x = 0

/-- Facts about money and reservations. -/
structure Money (t : Tree) (e : Nat) (own : Nat → Nat → Nat) (balance : Nat) : Prop where
  funds : t.fundsAt e = t.free + total t.node t.size (fun v => own v e) 0
  fundsFresh : t.fundsEpoch ≤ e
  reservationNode : ∀ i, i < t.reservationCount → (t.reservation i).node < t.size ∧ (t.reservation i).epoch ≤ e
  reservedLe : ∀ v x, sum t.reservationCount (fun i => if (t.reservation i).node = v ∧ (t.reservation i).epoch = x
    then (t.reservation i).left else 0) ≤ own v x
  balance : balance = t.free + sum t.reservationCount (fun i => (t.reservation i).left)

/-- Everything together, seen from epoch `e`. -/
structure Inv (w : State) (e : Nat) : Prop where
  shape : Shape w.tree.node w.tree.size e w.stoppedAt
  spent : Spent w.tree.node w.tree.size e w.own w.stoppedAt
  money : Money w.tree e w.own w.balance
  capped : ∀ u, u < w.tree.size → use w.tree.node e u ≤ max (w.peak u e) (w.tree.node u).cap
  past : ∀ u x, u < w.tree.size →
    total w.tree.node w.tree.size (fun v => w.own v x) u ≤ w.peak u x
  peakBlank : ∀ u x, w.tree.size ≤ u → w.peak u x = 0

theorem Inv.countersOk {w : State} {e : Nat} (h : Inv w e) :
    CountersOk w.tree.node w.tree.size e (fun v => w.own v e) w.stoppedAt where
  order := h.shape.order
  consistent := h.spent.consistent
  belowStopped c v hv hu hg := by
    simp only [stoppedBefore, Bool.and_eq_true, decide_eq_true_eq] at hg
    exact h.spent.belowStopped c v e hv hu hg.1 hg.2

end Leash
