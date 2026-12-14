import { describe, expect, it } from "vitest";
import { bodyWeightLoadKg, effectiveLoadKg } from "./effective-load";
import { kg } from "./units";

describe("effectiveLoadKg", () => {
  it("is the external load as entered, whatever the body weight", () => {
    expect(effectiveLoadKg("external", kg(100), null)).toBe(100);
    expect(effectiveLoadKg("external", kg(100), kg(80))).toBe(100);
    expect(effectiveLoadKg("external", kg(0), kg(80))).toBe(0);
  });

  it("adds a bodyweight Exercise's added load to the body weight", () => {
    // Weighted dip: 80 kg lifter with a 20 kg belt moves 100 kg.
    expect(effectiveLoadKg("bodyweight", kg(20), kg(80))).toBe(100);
    expect(effectiveLoadKg("bodyweight", kg(0), kg(80))).toBe(80);
    expect(effectiveLoadKg("bodyweight", null, kg(80))).toBe(80);
  });

  it("takes an assisted Exercise's assistance off the body weight", () => {
    // Band-assisted pull-up: 80 kg lifter with 25 kg of assistance moves 55 kg.
    expect(effectiveLoadKg("assisted", kg(25), kg(80))).toBe(55);
    expect(effectiveLoadKg("assisted", null, kg(80))).toBe(80);
  });

  it("never goes below zero when the assistance outweighs the body", () => {
    expect(effectiveLoadKg("assisted", kg(90), kg(80))).toBe(0);
  });

  it("is unknown for a bodyweight or assisted Exercise while no body weight is known", () => {
    expect(effectiveLoadKg("bodyweight", kg(20), null)).toBeNull();
    expect(effectiveLoadKg("assisted", kg(25), null)).toBeNull();
    expect(effectiveLoadKg("bodyweight", null, null)).toBeNull();
  });

  it("is the load as entered for a time-held or distance Exercise, which has no body weight in it", () => {
    expect(effectiveLoadKg("time", kg(10), kg(80))).toBe(10);
    expect(effectiveLoadKg("time", null, kg(80))).toBeNull();
    expect(effectiveLoadKg("distance", null, null)).toBeNull();
  });

  it("is unknown for an external-weight set with no load", () => {
    expect(effectiveLoadKg("external", null, kg(80))).toBeNull();
  });
});

describe("bodyWeightLoadKg", () => {
  it("is the effective load of a bodyweight or assisted set, weighted or not", () => {
    expect(bodyWeightLoadKg("bodyweight", kg(20), kg(80))).toBe(100);
    expect(bodyWeightLoadKg("bodyweight", null, kg(80))).toBe(80);
    expect(bodyWeightLoadKg("assisted", kg(20), kg(80))).toBe(60);
    expect(bodyWeightLoadKg("assisted", null, kg(80))).toBe(80);
    expect(bodyWeightLoadKg("assisted", kg(90), kg(80))).toBe(0);
  });

  it("is unknown without a body weight", () => {
    expect(bodyWeightLoadKg("bodyweight", kg(20), null)).toBeNull();
    expect(bodyWeightLoadKg("assisted", null, null)).toBeNull();
  });

  it("is nothing for a Load Type that does not move body weight", () => {
    for (const loadType of ["external", "time", "distance"] as const) expect(bodyWeightLoadKg(loadType, kg(20), kg(80))).toBeNull();
  });

  it("is nothing for a load that cannot be recorded", () => {
    for (const loadKg of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(bodyWeightLoadKg("bodyweight", kg(loadKg), kg(80))).toBeNull();
      expect(bodyWeightLoadKg("assisted", kg(loadKg), kg(80))).toBeNull();
    }
  });
});
