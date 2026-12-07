import { describe, expect, it } from "vitest";
import { effectiveLoadKg } from "./effective-load";

describe("effectiveLoadKg", () => {
  it("is the external load as entered, whatever the body weight", () => {
    expect(effectiveLoadKg("external", 100, null)).toBe(100);
    expect(effectiveLoadKg("external", 100, 80)).toBe(100);
    expect(effectiveLoadKg("external", 0, 80)).toBe(0);
  });

  it("adds a bodyweight Exercise's added load to the body weight", () => {
    // Weighted dip: 80 kg lifter with a 20 kg belt moves 100 kg.
    expect(effectiveLoadKg("bodyweight", 20, 80)).toBe(100);
    expect(effectiveLoadKg("bodyweight", 0, 80)).toBe(80);
    expect(effectiveLoadKg("bodyweight", null, 80)).toBe(80);
  });

  it("takes an assisted Exercise's assistance off the body weight", () => {
    // Band-assisted pull-up: 80 kg lifter with 25 kg of assistance moves 55 kg.
    expect(effectiveLoadKg("assisted", 25, 80)).toBe(55);
    expect(effectiveLoadKg("assisted", null, 80)).toBe(80);
  });

  it("never goes below zero when the assistance outweighs the body", () => {
    expect(effectiveLoadKg("assisted", 90, 80)).toBe(0);
  });

  it("is unknown for a bodyweight or assisted Exercise while no body weight is known", () => {
    expect(effectiveLoadKg("bodyweight", 20, null)).toBeNull();
    expect(effectiveLoadKg("assisted", 25, null)).toBeNull();
    expect(effectiveLoadKg("bodyweight", null, null)).toBeNull();
  });

  it("is the load as entered for a time-held or distance Exercise, which has no body weight in it", () => {
    expect(effectiveLoadKg("time", 10, 80)).toBe(10);
    expect(effectiveLoadKg("time", null, 80)).toBeNull();
    expect(effectiveLoadKg("distance", null, null)).toBeNull();
  });

  it("is unknown for an external-weight set with no load", () => {
    expect(effectiveLoadKg("external", null, 80)).toBeNull();
  });
});
