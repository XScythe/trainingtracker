import { describe, expect, it } from "vitest";
import { supportsExercise } from "./exercise-metadata";
import { achievableLoads, nextLoadAbove, presetSettings, type GymProfilePresetId, type GymProfileSettings } from "./gym-profile";
import { displayToKg, kg } from "./units";

const base: GymProfileSettings = { ...presetSettings("blank"), equipment: ["barbell", "dumbbell", "machine"] };

describe("achievableLoads", () => {
  it("builds barbell loads from the bar and plate pairs", () => {
    const loads = achievableLoads({
      ...base,
      plates: [
        { weightKg: kg(10), pairs: 1 },
        { weightKg: kg(2.5), pairs: 2 },
      ],
    });
    expect(loads.barbell).toEqual([20, 25, 30, 40, 45, 50]);
  });

  it("limits plates to the pairs owned", () => {
    expect(achievableLoads({ ...base, plates: [{ weightKg: kg(20), pairs: 1 }] }).barbell).toEqual([20, 60]);
  });

  it("steps dumbbells and machine stacks up to their maximum", () => {
    const loads = achievableLoads({
      ...base,
      dumbbellIncrementKg: kg(2),
      dumbbellMaxKg: kg(8),
      machineStackStepKg: kg(5),
      machineStackMaxKg: kg(15),
    });
    expect(loads.dumbbell).toEqual([2, 4, 6, 8]);
    expect(loads.machine).toEqual([5, 10, 15]);
  });

  it("keeps the last stack load when the maximum was entered in lb and rounded back to kg", () => {
    const loads = achievableLoads({ ...base, machineStackStepKg: kg(5), machineStackMaxKg: kg(49.999487) });
    expect(loads.machine).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
  });

  it("never offers a load above the maximum entered in lb", () => {
    const profile = { ...base, equipment: ["machine"], machineStackStepKg: kg(5), machineStackMaxKg: kg(49.990415) };
    expect(achievableLoads(profile).machine).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45]);
    expect(nextLoadAbove(profile, kg(45), "machine", "kg")).toBeNull();
  });

  it("returns nothing for Equipment the profile lacks", () => {
    const loads = achievableLoads({ ...base, equipment: ["body only"], dumbbellMaxKg: kg(10), plates: [{ weightKg: kg(5), pairs: 1 }] });
    expect(loads).toEqual({ barbell: [], dumbbell: [], machine: [] });
  });

  it("avoids floating-point noise with fractional plates", () => {
    const loads = achievableLoads({ ...base, plates: [{ weightKg: kg(1.25), pairs: 3 }] });
    expect(loads.barbell).toEqual([20, 22.5, 25, 27.5]);
  });

  it("finds the smallest increase above a load", () => {
    const profile = { ...base, plates: [{ weightKg: kg(2.5), pairs: 2 }] };
    expect(nextLoadAbove(profile, kg(25), "barbell", "kg")).toBe(30);
    expect(nextLoadAbove(profile, kg(30), "barbell", "kg")).toBeNull();
  });
});

describe("presets", () => {
  it("returns independent copies", () => {
    presetSettings("commercial").equipment.push("x");
    expect(presetSettings("commercial").equipment).not.toContain("x");
  });
});

describe("achievableLoads, plates and steps as a user may enter them", () => {
  it("lists barbell loads ascending whatever order the plates are listed in", () => {
    const profile = {
      ...base,
      plates: [
        { weightKg: kg(2.5), pairs: 1 },
        { weightKg: kg(10), pairs: 1 },
      ],
    };
    expect(achievableLoads(profile).barbell).toEqual([20, 25, 40, 45]);
    expect(nextLoadAbove(profile, kg(25), "barbell", "kg")).toBe(40);
  });

  it("counts loads less than a milligram apart once", () => {
    const profile = {
      ...base,
      plates: [
        { weightKg: kg(10), pairs: 1 },
        { weightKg: kg(10.0000001), pairs: 1 },
      ],
    };
    expect(achievableLoads(profile).barbell).toEqual([20, 40, 60]);
  });

  it("offers no dumbbells or stack loads for a step of 0", () => {
    const loads = achievableLoads({
      ...base,
      dumbbellIncrementKg: kg(0),
      dumbbellMaxKg: kg(10),
      machineStackStepKg: kg(0),
      machineStackMaxKg: kg(10),
    });
    expect(loads).toMatchObject({ dumbbell: [], machine: [] });
  });

  it("offers nothing up to a maximum of 0, however fine the step", () => {
    const loads = achievableLoads({ ...base, dumbbellIncrementKg: kg(0.001), dumbbellMaxKg: kg(0) });
    expect(loads.dumbbell).toEqual([]);
  });

  it("keeps the last step when it reads as the maximum in kg only", () => {
    // Eight steps of 5 lb are 18.1437 kg: "18.14" kg, but 40.00 lb against the 39.99 lb of 18.14 kg.
    const loads = achievableLoads({ ...base, dumbbellIncrementKg: displayToKg(5, "lb"), dumbbellMaxKg: kg(18.14) });
    expect(loads.dumbbell).toHaveLength(8);
  });

  it("keeps the last step when it reads as the maximum in lb only", () => {
    // 5.625 kg reads "12.40" lb, and 12.4 lb is 5.6245 kg: "5.62" against "5.63".
    const loads = achievableLoads({ ...base, machineStackStepKg: kg(5.625), machineStackMaxKg: displayToKg(12.4, "lb") });
    expect(loads.machine).toEqual([5.625]);
  });
});

describe("the Equipment a preset ticks", () => {
  const supports = (preset: GymProfilePresetId, equipment: string) => supportsExercise(presetSettings(preset), { equipment });

  it.each(["barbell", "dumbbell", "cable", "machine", "kettlebells", "bands"])("a Commercial gym has %s", (equipment) => {
    expect(supports("commercial", equipment)).toBe(true);
  });

  it.each(["commercial", "home-dumbbells", "bodyweight"] as const)("the %s preset supports an Exercise listed as body only", (preset) => {
    expect(supports(preset, "body only")).toBe(true);
  });
});
