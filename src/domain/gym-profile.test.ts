import { describe, expect, it } from "vitest";
import { achievableLoads, nextLoadAbove, presetSettings, supportsExercise, type GymProfileSettings } from "./gym-profile";

const base: GymProfileSettings = { ...presetSettings("blank"), equipment: ["barbell", "dumbbell", "machine"] };

describe("achievableLoads", () => {
  it("builds barbell loads from the bar and plate pairs", () => {
    const loads = achievableLoads({
      ...base,
      plates: [
        { weightKg: 10, pairs: 1 },
        { weightKg: 2.5, pairs: 2 },
      ],
    });
    expect(loads.barbell).toEqual([20, 25, 30, 40, 45, 50]);
  });

  it("limits plates to the pairs owned", () => {
    expect(achievableLoads({ ...base, plates: [{ weightKg: 20, pairs: 1 }] }).barbell).toEqual([20, 60]);
  });

  it("steps dumbbells and machine stacks up to their maximum", () => {
    const loads = achievableLoads({ ...base, dumbbellIncrementKg: 2, dumbbellMaxKg: 8, machineStackStepKg: 5, machineStackMaxKg: 15 });
    expect(loads.dumbbell).toEqual([2, 4, 6, 8]);
    expect(loads.machine).toEqual([5, 10, 15]);
  });

  it("keeps the last stack load when the maximum was entered in lb and rounded back to kg", () => {
    const loads = achievableLoads({ ...base, machineStackStepKg: 5, machineStackMaxKg: 49.999487 });
    expect(loads.machine).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
  });

  it("never offers a load above the maximum entered in lb", () => {
    const profile = { ...base, equipment: ["machine"], machineStackStepKg: 5, machineStackMaxKg: 49.990415 };
    expect(achievableLoads(profile).machine).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45]);
    expect(nextLoadAbove(profile, 45, "machine")).toBeNull();
  });

  it("returns nothing for Equipment the profile lacks", () => {
    const loads = achievableLoads({ ...base, equipment: ["body only"], dumbbellMaxKg: 10, plates: [{ weightKg: 5, pairs: 1 }] });
    expect(loads).toEqual({ barbell: [], dumbbell: [], machine: [] });
  });

  it("avoids floating-point noise with fractional plates", () => {
    const loads = achievableLoads({ ...base, plates: [{ weightKg: 1.25, pairs: 3 }] });
    expect(loads.barbell).toEqual([20, 22.5, 25, 27.5]);
  });

  it("finds the smallest increase above a load", () => {
    const profile = { ...base, plates: [{ weightKg: 2.5, pairs: 2 }] };
    expect(nextLoadAbove(profile, 25, "barbell")).toBe(30);
    expect(nextLoadAbove(profile, 30, "barbell")).toBeNull();
  });
});

describe("supportsExercise", () => {
  it("needs the Exercise's Equipment, or none", () => {
    const profile = presetSettings("home-dumbbells");
    expect(supportsExercise(profile, { equipment: "dumbbell" })).toBe(true);
    expect(supportsExercise(profile, { equipment: "barbell" })).toBe(false);
    expect(supportsExercise(profile, { equipment: null })).toBe(true);
  });
});

describe("presets", () => {
  it("returns independent copies", () => {
    presetSettings("commercial").equipment.push("x");
    expect(presetSettings("commercial").equipment).not.toContain("x");
  });
});
