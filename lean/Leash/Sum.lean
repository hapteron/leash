/-!
# Finite sums

`sum n f = f 0 + … + f (n - 1)`, with the few facts the rest of the development needs.
No external library is used anywhere in this project.
-/

namespace Leash

def sum : Nat → (Nat → Nat) → Nat
  | 0, _ => 0
  | n + 1, f => sum n f + f n

@[simp] theorem sum_zero (f : Nat → Nat) : sum 0 f = 0 := rfl

@[simp] theorem sum_succ (n : Nat) (f : Nat → Nat) : sum (n + 1) f = sum n f + f n := rfl

theorem sum_congr {n : Nat} {f g : Nat → Nat} (h : ∀ i, i < n → f i = g i) : sum n f = sum n g := by
  induction n with
  | zero => rfl
  | succ n ih =>
    simp only [sum_succ]
    rw [ih (fun i hi => h i (Nat.lt_succ_of_lt hi)), h n (Nat.lt_succ_self n)]

theorem sum_le {n : Nat} {f g : Nat → Nat} (h : ∀ i, i < n → f i ≤ g i) : sum n f ≤ sum n g := by
  induction n with
  | zero => exact Nat.le_refl _
  | succ n ih =>
    simp only [sum_succ]
    exact Nat.add_le_add (ih (fun i hi => h i (Nat.lt_succ_of_lt hi))) (h n (Nat.lt_succ_self n))

theorem sum_const_zero (n : Nat) : sum n (fun _ => 0) = 0 := by
  induction n with
  | zero => rfl
  | succ n ih => simp [ih]

theorem sum_eq_zero {n : Nat} {f : Nat → Nat} (h : ∀ i, i < n → f i = 0) : sum n f = 0 := by
  rw [sum_congr h, sum_const_zero]

theorem sum_add (n : Nat) (f g : Nat → Nat) : sum n (fun i => f i + g i) = sum n f + sum n g := by
  induction n with
  | zero => rfl
  | succ n ih => simp only [sum_succ, ih]; omega

theorem sum_comm (n m : Nat) (f : Nat → Nat → Nat) :
    sum n (fun i => sum m (fun j => f i j)) = sum m (fun j => sum n (fun i => f i j)) := by
  induction n with
  | zero => simp [sum_const_zero]
  | succ n ih => simp only [sum_succ, ih, sum_add]

/-- Two functions that differ only at `k` have sums that differ by the same amount. -/
theorem sum_change {n k : Nat} {f g : Nat → Nat} (hk : k < n)
    (h : ∀ i, i < n → i ≠ k → f i = g i) : sum n f + g k = sum n g + f k := by
  induction n with
  | zero => omega
  | succ n ih =>
    simp only [sum_succ]
    by_cases hkn : k = n
    · subst hkn
      have : sum k f = sum k g := sum_congr (fun i hi => h i (by omega) (by omega))
      omega
    · have h1 := ih (by omega) (fun i hi hne => h i (by omega) hne)
      have h2 := h n (by omega) (fun e => hkn e.symm)
      omega

theorem le_sum {n k : Nat} (f : Nat → Nat) (hk : k < n) : f k ≤ sum n f := by
  induction n with
  | zero => omega
  | succ n ih =>
    simp only [sum_succ]
    by_cases hkn : k = n
    · subst hkn; omega
    · have := ih (by omega); omega

theorem sum_le_const {n c : Nat} {f : Nat → Nat} (h : ∀ i, i < n → f i ≤ c) : sum n f ≤ n * c := by
  induction n with
  | zero => simp
  | succ n ih =>
    simp only [sum_succ, Nat.succ_mul]
    exact Nat.add_le_add (ih (fun i hi => h i (Nat.lt_succ_of_lt hi))) (h n (Nat.lt_succ_self n))

end Leash
