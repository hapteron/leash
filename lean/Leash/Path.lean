import Leash.Spec

/-!
# Paths and subtrees

Nodes are numbered in the order in which they are added, so a parent's number is always smaller than its child's.
That alone makes every walk to the root finite.
-/

namespace Leash

@[simp] theorem upd_same {α : Type} (f : Nat → α) (i : Nat) (x : α) : upd f i x i = x := by
  simp [upd]

theorem upd_other {α : Type} (f : Nat → α) {i j : Nat} (x : α) (h : j ≠ i) : upd f i x j = f j := by
  simp [upd, h]

/-- Parents come before children, for every id below `n`. -/
def Ordered (f : Nat → Node) (n : Nat) : Prop := ∀ c, 0 < c → c < n → (f c).parent < c

variable {f g : Nat → Node} {n : Nat}

theorem pathAll_zero (p : Nat → Bool) : pathAll f p 0 = p 0 := by
  rw [pathAll]; simp

theorem pathAll_step (p : Nat → Bool) {v : Nat} (h0 : v ≠ 0) (h : (f v).parent < v) :
    pathAll f p v = (p v && pathAll f p (f v).parent) := by
  rw [pathAll]; simp [h0, h]

theorem pathAll_self {p : Nat → Bool} {v : Nat} (h : pathAll f p v = true) : p v = true := by
  rw [pathAll] at h; simp at h; exact h.1

theorem under_refl (v : Nat) : under f v v = true := by
  rw [under]; simp

theorem under_zero (u : Nat) : under f u 0 = (u == 0) := by
  rw [under]; simp

theorem under_step (u : Nat) {v : Nat} (h0 : v ≠ 0) (h : (f v).parent < v) :
    under f u v = (u == v || under f u (f v).parent) := by
  rw [under]; simp [h0, h]

theorem under_parent {u v : Nat} (h0 : v ≠ 0) (h : (f v).parent < v)
    (hu : under f u (f v).parent = true) : under f u v = true := by
  rw [under_step u h0 h, hu]; simp

theorem under_le {u v : Nat} (h : under f u v = true) : u ≤ v := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    rw [under] at h
    by_cases huv : u = v
    · omega
    · by_cases h0 : v = 0
      · simp [h0] at h; omega
      · by_cases hp : (f v).parent < v
        · simp [huv, h0, hp] at h
          have := ih _ hp h
          omega
        · simp [huv, h0, hp] at h

theorem under_trans {a b c : Nat} (hab : under f a b = true) (hbc : under f b c = true) :
    under f a c = true := by
  induction c using Nat.strongRecOn with
  | _ c ih =>
    by_cases hbc' : b = c
    · subst hbc'; exact hab
    · rw [under] at hbc
      by_cases h0 : c = 0
      · simp [h0] at hbc; omega
      · by_cases hp : (f c).parent < c
        · simp [hbc', h0, hp] at hbc
          exact under_parent h0 hp (ih _ hp hbc)
        · simp [hbc', h0, hp] at hbc

/-- Of two ancestors of the same node, one is an ancestor of the other. -/
theorem under_linear {a b c : Nat} (ha : under f a c = true) (hb : under f b c = true) :
    under f a b = true ∨ under f b a = true := by
  induction c using Nat.strongRecOn with
  | _ c ih =>
    by_cases hac : a = c
    · subst hac; exact Or.inr hb
    · by_cases hbc : b = c
      · subst hbc; exact Or.inl ha
      · rw [under] at ha hb
        by_cases h0 : c = 0
        · simp [h0] at ha; omega
        · by_cases hp : (f c).parent < c
          · simp [hac, h0, hp] at ha
            simp [hbc, h0, hp] at hb
            exact ih _ hp ha hb
          · simp [hac, h0, hp] at ha

/-- Subtrees depend only on the parent links. -/
theorem under_congr {u v : Nat} (h : ∀ c, c ≤ v → (g c).parent = (f c).parent) :
    under g u v = under f u v := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    rw [under.eq_def g u v, under.eq_def f u v, h v (Nat.le_refl v)]
    by_cases h0 : v = 0
    · simp [h0]
    · by_cases hp : (f v).parent < v
      · simp [h0, hp, ih _ hp (fun c hc => h c (by omega))]
      · simp [h0, hp]

theorem pathAll_iff {p : Nat → Bool} (ho : Ordered f n) {v : Nat} (hv : v < n) :
    pathAll f p v = true ↔ ∀ u, under f u v = true → p u = true := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    by_cases h0 : v = 0
    · subst h0
      rw [pathAll_zero]
      constructor
      · intro h u hu
        rw [under_zero] at hu
        have : u = 0 := by simpa using hu
        rw [this]; exact h
      · intro h; exact h 0 (under_refl 0)
    · have hp := ho v (by omega) hv
      rw [pathAll_step p h0 hp]
      constructor
      · intro h u hu
        simp only [Bool.and_eq_true] at h
        rw [under_step u h0 hp] at hu
        simp only [Bool.or_eq_true, beq_iff_eq] at hu
        cases hu with
        | inl e => rw [e]; exact h.1
        | inr hu => exact (ih _ hp (by omega)).1 h.2 u hu
      · intro h
        simp only [Bool.and_eq_true]
        exact ⟨h v (under_refl v), (ih _ hp (by omega)).2 fun u hu => h u (under_parent h0 hp hu)⟩

/-- A path condition only sees the nodes on the path. -/
theorem pathAll_congr {p q : Nat → Bool} {v : Nat} (hpar : ∀ c, c ≤ v → (g c).parent = (f c).parent)
    (hpq : ∀ u, under f u v = true → q u = p u) : pathAll g q v = pathAll f p v := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    rw [pathAll.eq_def g q v, pathAll.eq_def f p v, hpar v (Nat.le_refl v), hpq v (under_refl v)]
    by_cases h0 : v = 0
    · simp [h0]
    · by_cases hp : (f v).parent < v
      · simp [h0, hp, ih _ hp (fun c hc => hpar c (by omega)) (fun u hu => hpq u (under_parent h0 hp hu))]
      · simp [h0, hp]

theorem root_above (ho : Ordered f n) {v : Nat} (hv : v < n) : under f 0 v = true := by
  induction v using Nat.strongRecOn with
  | _ v ih =>
    by_cases h0 : v = 0
    · subst h0; exact under_refl 0
    · have hp := ho v (by omega) hv
      exact under_parent h0 hp (ih _ hp (by omega))

end Leash
