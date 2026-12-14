import { describe, expect, it } from "vitest";
import { measured, type Measure } from "./set-prescription";
import { estimatedOneRepMaxKg, setEstimatedOneRepMaxKg } from "./estimated-one-rep-max";
import type { ReportSetLog } from "./session-report";
import { kg } from "./units";

/** What a test says differently of a fixture, its amount a plain number of the measure it names. */
type Overrides<T> = Partial<Omit<T, "measure" | "amount">> & { measure?: Measure; amount?: number };

const set = ({ measure = "reps", amount = 10, ...overrides }: Overrides<ReportSetLog> = {}): ReportSetLog => ({
  setType: "working",
  loadKg: kg(100),
  ...measured(measure, { amount }),
  ...overrides,
});

describe("the Estimated 1RM of a load and reps", () => {
  it("is the load × (1 + reps / 30), by Epley", () => {
    expect(estimatedOneRepMaxKg(kg(100), 10)).toBeCloseTo(133.333, 3);
    expect(estimatedOneRepMaxKg(kg(60), 6)).toBeCloseTo(72, 10);
  });

  it("is the load itself for a single rep, which needs no estimate", () => {
    expect(estimatedOneRepMaxKg(kg(100), 1)).toBe(100);
  });

  it("is estimated up to 12 reps and not above", () => {
    expect(estimatedOneRepMaxKg(kg(100), 12)).toBeCloseTo(140, 10);
    expect(estimatedOneRepMaxKg(kg(100), 13)).toBeNull();
  });

  it("is unknown without a rep or without a load moved", () => {
    expect(estimatedOneRepMaxKg(kg(100), 0)).toBeNull();
    expect(estimatedOneRepMaxKg(kg(0), 5)).toBeNull();
  });
});

describe("the Estimated 1RM of a Set Log", () => {
  it.each(["working", "drop", "failure"] as const)("is estimated from a %s set, a Hard Set", (setType) => {
    expect(setEstimatedOneRepMaxKg(set({ setType }), "external", null)).toBeCloseTo(133.333, 3);
  });

  it("is never estimated from a warm-up", () => {
    expect(setEstimatedOneRepMaxKg(set({ setType: "warm-up" }), "external", null)).toBeNull();
  });

  it("adds a bodyweight set's added load to the body weight", () => {
    expect(setEstimatedOneRepMaxKg(set({ loadKg: kg(20), amount: 6 }), "bodyweight", kg(80))).toBeCloseTo(120, 10);
    expect(setEstimatedOneRepMaxKg(set({ loadKg: null, amount: 6 }), "bodyweight", kg(80))).toBeCloseTo(96, 10);
  });

  it("takes an assisted set's assistance off the body weight", () => {
    expect(setEstimatedOneRepMaxKg(set({ loadKg: kg(20), amount: 6 }), "assisted", kg(80))).toBeCloseTo(72, 10);
    expect(setEstimatedOneRepMaxKg(set({ loadKg: kg(90), amount: 6 }), "assisted", kg(80))).toBeNull();
  });

  it.each(["bodyweight", "assisted"] as const)("is unknown for a %s set while the body weight is unknown", (loadType) => {
    expect(setEstimatedOneRepMaxKg(set({ loadKg: kg(20) }), loadType, null)).toBeNull();
  });

  it("has none for a hold or a distance", () => {
    expect(setEstimatedOneRepMaxKg(set({ measure: "seconds", amount: 10 }), "time", kg(80))).toBeNull();
    expect(setEstimatedOneRepMaxKg(set({ measure: "km", amount: 5, loadKg: null }), "distance", kg(80))).toBeNull();
    // A Set Log that counts something else than reps is none either, whatever the Load Type says.
    expect(setEstimatedOneRepMaxKg(set({ measure: "seconds", amount: 10 }), "external", null)).toBeNull();
  });
});
