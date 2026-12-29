/-!
# The rules of a LEASH tree

This file is the specification. It is an executable function, `Tree.step`, that takes the state the
contract stores, the block time and one request, and either refuses or returns the new state.
It contains no proofs. `Ledger.lean` adds the records that the theorems talk about, and the contract
is tested against runs of this same function.

A request names the node that asks for it (`by`). Here, a request is taken as authentic: the contracts check who the
caller is, or who signed.

Vocabulary

* **cap**: the most a node and everything under it may spend in one epoch. The caps of the children may add up
  to more than the cap of their parent.
* **floor**: the part of its parent's budget that a node is guaranteed in every epoch.
* **childFloors**: the sum of the floors of a node's children, without those that were stopped.
* **used**: what counts against the cap in the current epoch.
* **cost**: what a node costs its parent, `max floor used`. All budgets follow from this one rule.
* **reservation**: money set aside for one payee, who collects it later: a one-time payment in whole, a stream in parts.
* **free**: the money that is not in a reservation.
* **funds**: the money of an epoch, which is the free money and what was already spent or reserved in it.
-/

namespace Leash

/-- Replace the value of `f` at `i`. -/
def upd {α : Type} (f : Nat → α) (i : Nat) (x : α) : Nat → α := fun j => if j = i then x else f j

structure Node where
  parent    : Nat
  depth     : Nat
  cap       : Nat
  floor     : Nat
  childFloors  : Nat
  used      : Nat
  epoch     : Nat
  expiry    : Nat
  stopped       : Bool
  restricted    : Bool
  classical : Bool
  deriving Repr, DecidableEq, Inhabited

/-- What the contract's storage holds for a node that does not exist yet. -/
def blank : Node :=
  { parent := 0, depth := 0, cap := 0, floor := 0, childFloors := 0, used := 0, epoch := 0,
    expiry := 0, stopped := false, restricted := false, classical := false }

structure Reservation where
  node  : Nat
  payee : Nat
  epoch : Nat
  left  : Nat
  expiry  : Nat
  oneTime : Bool
  deriving Repr, DecidableEq, Inhabited

structure Tree where
  period     : Nat
  maxDepth   : Nat
  /-- The longest time that a reservation may last. -/
  maxTerm    : Nat
  pqOnly     : Bool
  size       : Nat
  node       : Nat → Node
  allowed    : Nat → Nat → Bool
  free       : Nat
  funds      : Nat
  fundsEpoch : Nat
  reservationCount       : Nat
  reservation        : Nat → Reservation

/-- Bring a node's counter into epoch `e`. A new epoch starts with the floors of the children already counted. -/
def Node.sync (n : Node) (e : Nat) : Node :=
  if n.epoch = e then n else { n with used := n.childFloors, epoch := e }

/-- What usage `x` of node `n` costs its parent: never less than what the node was guaranteed. -/
def Node.cost (n : Node) (x : Nat) : Nat := max n.floor x

/-- Add `a` to node `v` in epoch `e`. The parent is charged only for the part of the change that the
node's floor did not already cover, and the walk stops as soon as that part is zero.
`limit` is the money available this epoch; it binds at the root. -/
def charge (limit e : Nat) (f : Nat → Node) (v a : Nat) : Option (Nat → Node) :=
  if a = 0 then some f
  else
    let n := (f v).sync e
    let x := n.used + a
    if x ≤ n.cap then
      let f' := upd f v { n with used := x }
      if v = 0 then (if x ≤ limit then some f' else none)
      else if _h : (f v).parent < v then
        charge limit e f' (f v).parent (n.cost x - n.cost n.used)
      else none
    else none
termination_by v

/-- The exact reverse of `charge`. It cannot fail. -/
def refund (e : Nat) (f : Nat → Node) (v a : Nat) : Nat → Node :=
  if a = 0 then f
  else
    let n := (f v).sync e
    let x := n.used - a
    let f' := upd f v { n with used := x }
    if v = 0 then f'
    else if _h : (f v).parent < v then
      refund e f' (f v).parent (n.cost n.used - n.cost x)
    else f'
termination_by v

/-- `p` holds at `v` and at every ancestor of `v`. -/
def pathAll (f : Nat → Node) (p : Nat → Bool) (v : Nat) : Bool :=
  p v && (if v = 0 then true
    else if _h : (f v).parent < v then pathAll f p (f v).parent else false)
termination_by v

/-- `u` is `v` itself or an ancestor of `v`. -/
def under (f : Nat → Node) (u v : Nat) : Bool :=
  u == v || (if v = 0 then false
    else if _h : (f v).parent < v then under f u (f v).parent else false)
termination_by v

/-- Replace `old` by `new` in the sum of child floors of node `p`. The counter is first brought into the current epoch with the old
sum, so this alone changes nothing in this epoch. If both are the same, nothing changes at all. -/
def replaceChildFloor (e : Nat) (f : Nat → Node) (p old new : Nat) : Nat → Node :=
  if old = new then f
  else
    let n := (f p).sync e
    upd f p { n with childFloors := n.childFloors - old + new }

namespace Tree

def epochAt (t : Tree) (now : Nat) : Nat := now / t.period

/-- The money of epoch `e`: the free money and what was already spent or reserved in this epoch. -/
def fundsAt (t : Tree) (e : Nat) : Nat := if t.fundsEpoch = e then t.funds else t.free

/-- No node on the path to the root is stopped. -/
def notStopped (t : Tree) (v : Nat) : Bool := pathAll t.node (fun u => !(t.node u).stopped) v

/-- No node on the path to the root is stopped or expired. -/
def active (t : Tree) (now v : Nat) : Bool :=
  pathAll t.node (fun u => !(t.node u).stopped && decide (now < (t.node u).expiry)) v

/-- Every restricted node on the path allows this payee. -/
def payeeAllowed (t : Tree) (v payee : Nat) : Bool :=
  pathAll t.node (fun u => !(t.node u).restricted || t.allowed u payee) v

/-- Node `s` may ask for something. The root does not expire here. -/
def mayAct (t : Tree) (now s : Nat) : Bool := s == 0 || t.active now s

/-- Node `s` may change the limits, the authority and the payees of `v`: a strict ancestor, or the root for itself. -/
def mayChange (t : Tree) (s v : Nat) : Bool := under t.node s v && (s != v || v == 0)

end Tree

inductive Op where
  | deposit  (amount : Nat)
  | withdraw (amount : Nat)
  | addNode     (by_ parent cap floor expiry : Nat) (classical : Bool)
  | setLimits   (by_ v cap floor expiry : Nat)
  | setAuthority    (by_ v : Nat) (classical : Bool)
  | restrictPayees    (by_ v : Nat) (on : Bool)
  | allowPayee    (by_ v payee : Nat) (ok : Bool)
  | stopNode      (by_ v : Nat)
  | stopWithSecret     (v : Nat)
  | pay      (v payee amount : Nat)
  | reserve  (v payee amount expiry : Nat) (oneTime : Bool)
  | claim    (i amount : Nat)
  | release  (i : Nat) (agreed : Bool)
  deriving Repr, DecidableEq

namespace Tree

/-- Stop node `v` for good. From the next epoch on, others can spend what its floor had taken from the parent. A node that is
stopped already stays as it is. If that was refused, a node could stop itself first, and a list of requests that stops it and
others would fail as a whole. -/
def doStop (t : Tree) (e v : Nat) : Tree :=
  let f := if v = 0 then t.node else replaceChildFloor e t.node (t.node v).parent (t.node v).floor 0
  { t with node := if (t.node v).stopped then t.node else upd f v { f v with stopped := true } }

/-- Take `a` out of the free money and out of the budget of `v` and its ancestors. -/
def spend (t : Tree) (now v payee a : Nat) : Option Tree :=
  let e := t.epochAt now
  if v < t.size ∧ 0 < a ∧ a ≤ t.free ∧ t.active now v = true ∧ t.payeeAllowed v payee = true then
    match charge (t.fundsAt e) e t.node v a with
    | some f => some { t with node := f, free := t.free - a, funds := t.fundsAt e, fundsEpoch := e }
    | none => none
  else none

/-- The record written for a new node under `p`. -/
def newNode (t : Tree) (e p cap floor expiry : Nat) (classical : Bool) : Node where
  parent := p
  depth := (t.node p).depth + 1
  cap := cap
  floor := floor
  childFloors := 0
  used := 0
  epoch := e
  expiry := expiry
  stopped := false
  restricted := false
  classical := classical

/-- One request at time `now`. `none` means the contract reverts. -/
def step (t : Tree) (now : Nat) : Op → Option Tree
  | .deposit a =>
    let e := t.epochAt now
    some { t with free := t.free + a, funds := t.fundsAt e + a, fundsEpoch := e }
  | .withdraw a =>
    let e := t.epochAt now
    if a ≤ t.free then
      some { t with free := t.free - a, funds := t.fundsAt e - a, fundsEpoch := e }
    else none
  | .addNode s p cap floor expiry classical =>
    let e := t.epochAt now
    if p < t.size ∧ under t.node s p = true ∧ t.mayAct now s = true ∧ t.active now p = true
        ∧ floor ≤ cap ∧ (t.node p).childFloors + floor ≤ (t.node p).floor
        ∧ (t.node p).depth < t.maxDepth ∧ (classical = true → t.pqOnly = false) then
      match charge (t.fundsAt e) e (upd t.node t.size (t.newNode e p cap floor expiry classical)) p floor with
      | some f => some { t with
          size := t.size + 1, node := replaceChildFloor e f p 0 floor
          allowed := upd t.allowed t.size (fun _ => false) }
      | none => none
    else none
  | .setLimits s v cap floor expiry =>
    let e := t.epochAt now
    let n := t.node v
    if v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true ∧ t.notStopped v = true
        ∧ n.childFloors ≤ floor ∧ floor ≤ cap then
      let f := upd t.node v { n with cap := cap, floor := floor, expiry := expiry }
      if v = 0 then (if floor = cap then some { t with node := f } else none)
      else
        let p := n.parent
        let u := (n.sync e).used
        if (t.node p).childFloors - n.floor + floor ≤ (t.node p).floor then
          let was := max n.floor u
          let is := max floor u
          match charge (t.fundsAt e) e f p (is - was) with
          | some g => some { t with node := replaceChildFloor e (refund e g p (was - is)) p n.floor floor }
          | none => none
        else none
    else none
  | .setAuthority s v classical =>
    if v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true
        ∧ (classical = true → t.pqOnly = false ∧ v ≠ 0) then
      some { t with node := upd t.node v { t.node v with classical := classical } }
    else none
  | .restrictPayees s v on =>
    if v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true then
      some { t with node := upd t.node v { t.node v with restricted := on } }
    else none
  | .allowPayee s v payee ok =>
    if v < t.size ∧ t.mayChange s v = true ∧ t.mayAct now s = true then
      some { t with allowed := upd t.allowed v (upd (t.allowed v) payee ok) }
    else none
  | .stopNode s v =>
    if v < t.size ∧ under t.node s v = true ∧ t.mayAct now s = true then some (t.doStop (t.epochAt now) v) else none
  | .stopWithSecret v => if v < t.size then some (t.doStop (t.epochAt now) v) else none
  | .pay v payee a => t.spend now v payee a
  | .reserve v payee a expiry oneTime =>
    -- Otherwise nobody could collect a one-time payment, and anybody could release a stream before its payee has claimed it.
    if now < expiry ∧ expiry ≤ now + t.maxTerm then
      match t.spend now v payee a with
      | some t' => some { t' with
          reservationCount := t.reservationCount + 1
          reservation := upd t.reservation t.reservationCount
            { node := v, payee := payee, epoch := t.epochAt now, left := a, expiry := expiry, oneTime := oneTime } }
      | none => none
    else none
  | .claim i q =>
    -- The token pays out a one-time payment, in whole and only before it expires.
    if i < t.reservationCount ∧ 0 < q ∧ q ≤ (t.reservation i).left
        ∧ ((t.reservation i).oneTime = true → q = (t.reservation i).left ∧ now < (t.reservation i).expiry) then
      some { t with reservation := upd t.reservation i { t.reservation i with left := (t.reservation i).left - q } }
    else none
  | .release i agreed =>
    let e := t.epochAt now
    let b := t.reservation i
    if i < t.reservationCount ∧ 0 < b.left ∧ (agreed = true ∨ b.expiry ≤ now) then
      some { t with
        node := if b.epoch = e then refund e t.node b.node b.left else t.node
        free := t.free + b.left
        funds := t.fundsAt e + (if b.epoch = e then 0 else b.left)
        fundsEpoch := e
        reservation := upd t.reservation i { b with left := 0 } }
    else none

/-- A new tree: one root node, no money. The root's floor equals its cap, and its key is never classical. -/
def initial (period maxDepth maxTerm cap expiry : Nat) (pqOnly : Bool) : Tree where
  period := period
  maxDepth := maxDepth
  maxTerm := maxTerm
  pqOnly := pqOnly
  size := 1
  node := fun i => if i = 0 then
      { parent := 0, depth := 0, cap := cap, floor := cap, childFloors := 0, used := 0, epoch := 0,
        expiry := expiry, stopped := false, restricted := false, classical := false }
    else blank
  allowed := fun _ _ => false
  free := 0
  funds := 0
  fundsEpoch := 0
  reservationCount := 0
  reservation := fun _ => { node := 0, payee := 0, epoch := 0, left := 0, expiry := 0, oneTime := false }

end Tree

/-- The most `v` can spend right now, as far as budgets go. Proved exact in `Floors.lean` (`charge_iff`). -/
def spendable (limit e : Nat) (f : Nat → Node) (v : Nat) : Nat :=
  let n := (f v).sync e
  if v = 0 then min n.cap limit - n.used
  else if _h : (f v).parent < v then
    min (n.cap - n.used) ((n.floor - n.used) + spendable limit e f (f v).parent)
  else 0
termination_by v

end Leash
