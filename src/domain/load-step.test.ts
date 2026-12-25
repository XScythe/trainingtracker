import { describe, expect, it } from "vitest";
import { presetSettings } from "./gym-profile";
import { steppedBy, steppedLoad, type StepDirection } from "./load-step";
import { displayToKg, kg, shownWeight, type WeightUnit } from "./units";

const barbell = { loadType: "external", equipment: "barbell", requiredEquipment: ["barbell"] } as const;
const dip = { loadType: "bodyweight", equipment: "body only", requiredEquipment: [] } as const;
const profile = presetSettings("commercial");
const step = (loadKg: number, direction: StepDirection, unit: WeightUnit = "kg") =>
  steppedLoad({ profile, exercise: barbell }, kg(loadKg), direction, unit);

describe("steppedLoad", () => {
  it("goes to the next load the Gym Profile can make", () => {
    expect(step(60, "up")).toBe(62.5);
    expect(step(60, "down")).toBe(57.5);
    expect(step(61, "up")).toBe(62.5);
    expect(step(61, "down")).toBe(60);
  });

  it("goes on below the empty bar, down to nothing", () => {
    expect(step(20, "down")).toBe(17.5);
    expect(step(1, "down")).toBe(0);
    expect(step(0, "down")).toBe(0);
  });

  it("goes on past the heaviest load the Gym Profile can make", () => {
    expect(step(5000, "up")).toBe(5002.5);
  });

  it("steps by 2.5 kg or 5 lb without a Gym Profile, or for added load", () => {
    const at = { profile: null, exercise: barbell };
    expect(steppedLoad(at, kg(61), "up", "kg")).toBe(62.5);
    expect(steppedLoad({ profile, exercise: dip }, kg(0), "up", "kg")).toBe(2.5);
    expect(shownWeight(steppedLoad(at, displayToKg(135, "lb"), "up", "lb"), "lb")).toBe(140);
    expect(shownWeight(steppedLoad(at, displayToKg(135, "lb"), "down", "lb"), "lb")).toBe(130);
  });

  it("always reads as another number", () => {
    for (let load = 20; load < 120; load += 0.5) {
      expect(shownWeight(step(load, "up", "lb"), "lb")).toBeGreaterThan(shownWeight(kg(load), "lb"));
      expect(shownWeight(step(load, "down", "lb"), "lb")).toBeLessThan(shownWeight(kg(load), "lb"));
    }
  });
});

describe("steppedBy", () => {
  it.each([
    [8, 1, "up", 9],
    [0, 1, "down", 0],
    [42, 5, "up", 45],
    [42, 5, "down", 40],
    [0.3, 0.1, "up", 0.4],
    [0.3, 0.1, "down", 0.2],
  ] as const)("takes %s by %s %s to %s", (value, by, direction, expected) => {
    expect(steppedBy(value, by, direction)).toBe(expected);
  });
});
