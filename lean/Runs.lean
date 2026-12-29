import Leash

/-!
# Test runs for the contract

`lake exe runs SEED VAULTS REQUESTS` tries random requests on `Tree.step`, the function the theorems are about, and prints every answer
and every change of state. The contract repeats the same requests in `contracts/test/Conformance.t.sol` and has to agree each time,
refusals included.

Requests are not uniformly random. Amounts are at the limit or one above it, times at the end of epochs and at deadlines. Most signers are
entitled to what they ask for, and some are not. Time passes slowly, because the counters matter most when many requests fall into one
epoch.

One line per vault, in 32-bit words, hexadecimal:
header: period maxDepth maxTerm cap expiry pqOnly start steps
step:   now opcode a1 … a7 ok, and if ok:
        size free funds fundsEpoch reservationCount
        k, then k changed nodes: index parent depth cap floor childFloors used epoch expiry stopped restricted classical payees
        k, then k changed reservations: index node payee epoch left expiry oneTime
        what each node can spend right now
-/

open Leash

structure Rng where
  state : UInt64

abbrev Gen := StateM Rng

def word : Gen UInt64 := do
  let s := (← get).state + 0x9E3779B97F4A7C15
  set { state := s : Rng }
  let z := (s ^^^ (s >>> 30)) * 0xBF58476D1CE4E5B9
  let z := (z ^^^ (z >>> 27)) * 0x94D049BB133111EB
  return z ^^^ (z >>> 31)

/-- A number from 0 to n. -/
def upTo (n : Nat) : Gen Nat := do return (← word).toNat % (n + 1)

def between (a b : Nat) : Gen Nat := do return a + (← upTo (b - a))

def oneIn (n : Nat) : Gen Bool := do return (← upTo (n - 1)) == 0

def pick {α : Type} [Inhabited α] (l : List α) : Gen α := do
  return l[(← upTo (l.length - 1))]?.getD default

def payees : List Nat := [1, 2, 3, 4]

def available (t : Tree) (now v : Nat) : Nat :=
  if t.active now v then
    min t.free (spendable (t.fundsAt (t.epochAt now)) (t.epochAt now) t.node v)
  else 0

/-- Nodes in a situation that is rare but matters: they are below a stopped node, or have used exactly their floor or more than their cap,
or what they cost goes on to the second node above. -/
def specialNodes (t : Tree) (now : Nat) : List Nat :=
  let used := fun v => ((t.node v).sync (t.epochAt now)).used
  (List.range t.size).filter fun v =>
    let n := t.node v
    let p := t.node n.parent
    (!n.stopped && !t.notStopped v) || (used v == n.floor && 0 < used v) || n.cap < used v
      || (n.parent != 0 && 0 < p.floor && p.floor ≤ used n.parent)

def openReservations (t : Tree) : List Nat :=
  (List.range t.reservationCount).filter fun i => 0 < (t.reservation i).left

/-- The same for reservations: the node that made them was stopped, or may not pay this payee any more. -/
def specialReservations (t : Tree) : List Nat :=
  (openReservations t).filter fun i =>
    let b := t.reservation i
    !t.notStopped b.node || !t.payeeAllowed b.node b.payee

/-- Usually a node that can act, often a special one, sometimes any node, rarely one that does not exist. -/
def someNode (t : Tree) (now : Nat) : Gen Nat := do
  if ← oneIn 25 then return t.size
  let special := specialNodes t now
  if !special.isEmpty && (← oneIn 3) then return ← pick special
  let activeNodes := (List.range t.size).filter (t.active now)
  if activeNodes.isEmpty || (← oneIn 8) then upTo (t.size - 1) else pick activeNodes

/-- Usually a node entitled to rule `v`, sometimes one that is entitled but stopped or expired. In one of `wrong` cases, `v` itself or any
node. -/
def someEntitled (t : Tree) (now v : Nat) (wrong : Nat := 7) : Gen Nat := do
  if ← oneIn wrong then return ← if ← oneIn 3 then pure v else upTo (t.size - 1)
  let inactive := (List.range t.size).filter fun s => t.mayChange s v && !t.mayAct now s
  if !inactive.isEmpty && (← oneIn 3) then return ← pick inactive
  let l := (List.range t.size).filter fun s => t.mayChange s v && t.mayAct now s
  if l.isEmpty then return 0 else pick l

/-- Usually exactly what fits, or one more. -/
def around (n : Nat) : Gen Nat := do
  match ← upTo 7 with
  | 0 | 1 => return n
  | 2 => return n + 1
  | 3 => return n - 1
  | 4 => upTo 3
  | _ => upTo n

def somePayee (t : Tree) (v : Nat) : Gen Nat := do
  let ok := payees.filter (t.payeeAllowed v)
  if ok.isEmpty || (← oneIn 5) then pick payees else pick ok

/-- Mostly a few seconds later. Sometimes the end of the epoch or a deadline, or one second before. -/
def someTime (t : Tree) (now : Nat) : Gen Nat := do
  let e := t.epochAt now
  if (List.range t.size).all (available t now · == 0) && (← oneIn 8) then return (e + 1) * t.period
  match ← upTo 39 with
  | 0 => return (e + 1) * t.period
  | 1 => return (e + 1) * t.period - 1
  | 2 => return now + t.period * (← upTo 2)
  | 3 | 4 | 5 =>
    let marks := ((List.range t.size).map fun v => (t.node v).expiry)
      ++ (openReservations t).map fun i => (t.reservation i).expiry
    let near := marks.filter fun m => now < m && m < now + 3 * t.period
    if near.isEmpty then return now else return (← pick near) - (← upTo 1)
  | 6 | 7 => return now
  | _ => return now + (← upTo (t.period / 40))

def someOp (t : Tree) (now : Nat) : Gen Op := do
  let left := openReservations t
  let special := specialReservations t
  -- What expires in this second gets a request at once.
  let dueNodes := (List.range t.size).filter fun v => (t.node v).expiry == now
  let dueReservations := left.filter fun i => (t.reservation i).expiry == now
  let r ← if !dueReservations.isEmpty && (← oneIn 2) then between 76 99
    else if !dueNodes.isEmpty && (← oneIn 2) then between 46 75
    else upTo 99
  if r < 3 then
    return .deposit (← between 1 1500)
  else if r < 4 then
    return .withdraw (← around t.free)
  else if r < (if t.size < 5 then 36 else 14) then
    let p ← someNode t now
    let s ← if ← oneIn 7 then upTo (t.size - 1)
      else pick ((List.range t.size).filter fun s => under t.node s p)
    let free := (t.node p).floor - (t.node p).childFloors
    let floor ← if ← oneIn 3 then pure 0 else around free
    let cap ← if ← oneIn 10 then around floor else between floor (floor + (t.node p).cap)
    let expiry ← match ← upTo 11 with
      | 0 => upTo now
      | 1 | 2 => between now (now + 3 * t.period)
      | _ => pure (now + 100 * t.period)
    return .addNode s p cap floor expiry (← oneIn 3)
  else if r < 33 then
    let v ← someNode t now
    let s ← someEntitled t now v
    let n := t.node v
    let p := t.node n.parent
    let floor ← match ← upTo 5 with
      | 0 | 1 => around n.childFloors
      | 2 => around (p.floor - (p.childFloors - n.floor))
      | 3 => around (n.sync (t.epochAt now)).used
      | _ => around n.floor
    let cap ← if v == 0 && !(← oneIn 5) then pure floor else
      match ← upTo 2 with
      | 0 => around floor
      | 1 => around (n.sync (t.epochAt now)).used
      | _ => between floor (floor + 500)
    let expiry ← if ← oneIn 12 then upTo (now + 2 * t.period) else pure (now + 100 * t.period)
    return .setLimits s v cap floor expiry
  else if r < 36 then
    let v ← someNode t now
    return .setAuthority (← someEntitled t now v 3) v (← oneIn 2)
  else if r < 39 then
    let v ← someNode t now
    return .restrictPayees (← someEntitled t now v 3) v (← oneIn 2)
  else if r < 43 then
    let v ← someNode t now
    return .allowPayee (← someEntitled t now v 3) v (← pick payees) !(← oneIn 5)
  else if r < 46 then
    -- Half of the stops are for nodes that cannot act anyway, so that enough others are left.
    let inactive := (List.range t.size).filter fun v => !t.active now v
    let v ← if !inactive.isEmpty && (← oneIn 2) then pick inactive else someNode t now
    let v := if v == 0 then t.size - 1 else v
    if ← oneIn 3 then return .stopWithSecret v
    return .stopNode (← if ← oneIn 3 then upTo (t.size - 1) else someEntitled t now v) v
  else if r < 76 || (left.isEmpty && !(← oneIn 12)) then
    let able := (List.range t.size).filter fun v => 0 < available t now v
    let v ← if !dueNodes.isEmpty && (← oneIn 2) then pick dueNodes
      else if able.isEmpty || (← oneIn 4) then someNode t now else pick able
    let n := t.node v
    let a ← match ← upTo 3 with
      | 0 => around (n.floor - (n.sync (t.epochAt now)).used)
      | 1 => around (available t now v)
      | _ => upTo (available t now v / 3)
    let a := if a == 0 && !(← oneIn 12) then 1 else a
    let m ← somePayee t v
    if ← oneIn 2 then return .pay v m a
    let expiry ← match ← upTo 24 with
      | 0 => around now
      | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 => pure (now + (← around t.maxTerm))
      | _ => pure (now + (← upTo (4 * t.period)))
    return .reserve v m a expiry (← oneIn 2)
  else
    let i ← if left.isEmpty || (← oneIn 12) then upTo t.reservationCount
      else if !dueReservations.isEmpty && (← oneIn 2) then pick dueReservations
      else if !special.isEmpty && (← oneIn 2) then pick special else pick left
    let b := t.reservation i
    if r < 85 then
      return .claim i (← if b.oneTime && !(← oneIn 4) then pure b.left else around b.left)
    else
      return .release i ((← oneIn 2) || (now < b.expiry && (← oneIn 2)))

def bit (b : Bool) : Nat := if b then 1 else 0

def Op.words : Op → List Nat
  | .deposit a => [0, a]
  | .withdraw a => [1, a]
  | .addNode s p c f x cl => [2, s, p, c, f, x, bit cl]
  | .setLimits s v c f x => [3, s, v, c, f, x]
  | .setAuthority s v cl => [4, s, v, bit cl]
  | .restrictPayees s v on => [5, s, v, bit on]
  | .allowPayee s v m ok => [6, s, v, m, bit ok]
  | .stopNode s v => [7, s, v]
  | .stopWithSecret v => [8, v]
  | .pay v m a => [9, v, m, a]
  | .reserve v m a expiry one => [10, v, m, a, expiry, bit one]
  | .claim i q => [11, i, q]
  | .release i agreed => [12, i, bit agreed]

def nodeWords (t : Tree) (v : Nat) : List Nat :=
  let n := t.node v
  [n.parent, n.depth, n.cap, n.floor, n.childFloors, n.used, n.epoch, n.expiry, bit n.stopped, bit n.restricted,
    bit n.classical, payees.foldl (fun m p => m + bit (t.allowed v p) * 2 ^ p) 0]

def reservationWords (t : Tree) (i : Nat) : List Nat :=
  let b := t.reservation i
  [b.node, b.payee, b.epoch, b.left, b.expiry, bit b.oneTime]

def changes (old new : Nat → List Nat) (was now : Nat) : List Nat :=
  let l := (List.range now).filter fun i => was ≤ i || old i != new i
  l.length :: l.flatMap fun i => i :: new i

def stateWords (t t' : Tree) (now : Nat) : List Nat :=
  [t'.size, t'.free, t'.funds, t'.fundsEpoch, t'.reservationCount]
    ++ changes (nodeWords t) (nodeWords t') t.size t'.size
    ++ changes (reservationWords t) (reservationWords t') t.reservationCount t'.reservationCount
    ++ (List.range t'.size).map (available t' now)

def pad (l : List Nat) (n : Nat) : List Nat := l ++ List.replicate (n - l.length) 0

def hex (n : Nat) : String :=
  let d := Nat.toDigits 16 n
  String.ofList (List.replicate (8 - d.length) '0' ++ d)

/-- Accepted and refused requests per opcode. -/
abbrev Tally := Array (Nat × Nat)

def run (steps : Nat) (tally : Tally) : Gen (String × Tally) := do
  let period ← between 60 200
  let cap ← between 200 2000
  let start ← between 1000000 2000000
  let pqOnly ← oneIn 6
  let expiry := start + (← pick [6, 1000, 1000, 1000, 1000]) * period
  let depth ← between 1 5
  let term ← pick [2 * period, 4 * period, 100 * period]
  let mut t := Tree.initial period depth term cap expiry pqOnly
  let mut now := start
  let mut out := String.join ([period, depth, term, cap, expiry, bit pqOnly, start, steps].map hex)
  let mut tally := tally
  for k in [0:steps] do
    now ← someTime t now
    -- In every second vault, the owner's node is stopped near the end. Afterwards nobody can pay any more.
    let op ← if k == 0 then pure (Op.deposit (← between 500 5000))
      else if k + 8 == steps && (← oneIn 2) then pure (Op.stopWithSecret 0) else someOp t now
    let words := Op.words op
    out := out ++ hex now ++ String.join ((pad words 8).map hex)
    let c := words.headD 0
    let (yes, no) := tally[c]?.getD (0, 0)
    match t.step now op with
    | some t' =>
      out := out ++ hex 1 ++ String.join ((stateWords t t' now).map hex)
      t := t'
      tally := tally.set! c (yes + 1, no)
    | none =>
      out := out ++ hex 0
      tally := tally.set! c (yes, no + 1)
  return (out, tally)

def main (args : List String) : IO Unit := do
  let num (i : Nat) (d : Nat) := (args[i]?.bind String.toNat?).getD d
  let mut rng : Rng := { state := UInt64.ofNat (num 0 1) }
  let mut tally : Tally := Array.replicate 13 (0, 0)
  for _ in [0:num 1 10] do
    let ((line, tally'), rng') := (run (num 2 60) tally).run rng
    rng := rng'
    tally := tally'
    IO.println line
  let names := ["deposit", "withdraw", "addNode", "setLimits", "setAuthority", "restrictPayees", "allowPayee", "stopNode", "stopWithSecret", "pay",
    "reserve", "claim", "release"]
  for (n, (yes, no)) in names.zip tally.toList do
    IO.eprintln s!"{n}: {yes} accepted, {no} refused"
