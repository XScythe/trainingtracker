import { describe, expect, it } from "vitest";
import { presetSettings, type GymProfileSettings } from "./gym-profile";
import { warmUpSets, type WarmUpExercise } from "./warm-up";

const commercial = presetSettings("commercial");
const barbell: WarmUpExercise = { loadType: "external", equipmentCategories: ["barbell"] };

const set = (loadKg: number, reps: number) => ({ loadKg, reps });

describe("warmUpSets, barbell", () => {
  it("ramps a heavy working load: bar × 10, then ~50% × 5, ~70% × 3, ~85% × 1, each loadable", () => {
    // 50% = 70, 70% = 98 → 97.5, 85% = 119 → 120.
    expect(warmUpSets(commercial, barbell, 140)).toEqual([set(20, 10), set(70, 5), set(97.5, 3), set(120, 1)]);
  });

  it("ramps a medium working load", () => {
    // 30, 42 → 42.5, 51 → 50.
    expect(warmUpSets(commercial, barbell, 60)).toEqual([set(20, 10), set(30, 5), set(42.5, 3), set(50, 1)]);
  });

  it("drops ramp steps that round to the bar or to the step before, for a light working load", () => {
    // 15 and 21 both round to the bar; only 85% = 25.5 → 25 is a step up.
    expect(warmUpSets(commercial, barbell, 30)).toEqual([set(20, 10), set(25, 1)]);
  });

  it("keeps only the empty bar when every other step would round to it or to the working load", () => {
    expect(warmUpSets(commercial, barbell, 22.5)).toEqual([set(20, 10)]);
  });

  it("never warms up to or past the working load", () => {
    // 85% of 27.5 rounds to 22.5, still below; a step that rounds up to the working load is dropped.
    const sets = warmUpSets(commercial, barbell, 27.5);
    expect(sets.every((s) => s.loadKg < 27.5)).toBe(true);
    const plain = warmUpSets({ ...commercial, plates: [{ weightKg: 10, pairs: 1 }] }, barbell, 40);
    // Loadable: 20 and 40; 50% = 20, 70% = 28 → 20, 85% = 34 → 40 = working load: dropped.
    expect(plain).toEqual([set(20, 10)]);
  });

  it("has no warm-ups at or below the bar", () => {
    expect(warmUpSets(commercial, barbell, 20)).toEqual([]);
    expect(warmUpSets(commercial, barbell, 15)).toEqual([]);
  });

  it("rounds to the loads the plates make, not to even numbers", () => {
    const odd: GymProfileSettings = { ...commercial, plates: [{ weightKg: 7, pairs: 2 }], barbellKg: 10 };
    // Loadable: 10, 24, 38. Working 38: 50% = 19 → 24 (5 away vs 9), 70% = 26.6 → 24, 85% = 32.3 → 38 = working: dropped.
    expect(warmUpSets(odd, barbell, 38)).toEqual([set(10, 10), set(24, 5)]);
  });
});

describe("warmUpSets, other equipment", () => {
  it("ramps a dumbbell Exercise through the dumbbells the Gym Profile has, with no bar step", () => {
    const home = presetSettings("home-dumbbells");
    const dumbbell: WarmUpExercise = { loadType: "external", equipmentCategories: ["dumbbell"] };
    // Dumbbells 2, 4 … 24: 50% = 12, 70% = 16.8 → 16, 85% = 20.4 → 20.
    expect(warmUpSets(home, dumbbell, 24)).toEqual([set(12, 5), set(16, 3), set(20, 1)]);
  });

  it("rounds down when two loads are equally near", () => {
    const home = presetSettings("home-dumbbells");
    const dumbbell: WarmUpExercise = { loadType: "external", equipmentCategories: ["dumbbell"] };
    // 85% of 20 = 17: 16 and 18 are equally near.
    expect(warmUpSets(home, dumbbell, 20)).toEqual([set(10, 5), set(14, 3), set(16, 1)]);
  });

  it("ramps a machine Exercise through its stack steps", () => {
    const machine: WarmUpExercise = { loadType: "external", equipmentCategories: ["machine"] };
    // Stack 5, 10 … 100: 50, 70, 85.
    expect(warmUpSets(commercial, machine, 100)).toEqual([set(50, 5), set(70, 3), set(85, 1)]);
  });

  it("has no suggestion when the Gym Profile can't load the Exercise's equipment", () => {
    const home = presetSettings("home-dumbbells");
    expect(warmUpSets(home, { loadType: "external", equipmentCategories: ["barbell"] }, 100)).toEqual([]);
    expect(warmUpSets(commercial, { loadType: "external", equipmentCategories: ["cable"] }, 50)).toEqual([]);
    expect(warmUpSets(commercial, { loadType: "external", equipmentCategories: [] }, 50)).toEqual([]);
  });
});

describe("warmUpSets, Load Types without warm-ups", () => {
  it.each(["bodyweight", "assisted", "time", "distance"] as const)("suggests none for %s Exercises", (loadType) => {
    expect(warmUpSets(commercial, { loadType, equipmentCategories: ["barbell"] }, 100)).toEqual([]);
  });
});
