import { describe, expect, it } from "vitest";
import { bestSet } from "./best-set";
import type { LoadType } from "./exercise-enrichment";
import { kg, km } from "./units";

const reps = (amount: number, loadKg: number | null, loadType: LoadType = "external") => ({
  measure: "reps" as const,
  amount,
  loadKg: loadKg === null ? null : kg(loadKg),
  loadType,
});

describe("bestSet", () => {
  it("has none of no sets", () => expect(bestSet([])).toBeNull());
  it("takes the strongest: more reps can outdo more load", () => {
    expect(bestSet([reps(8, 60), reps(1, 65), reps(8, 57.5)])).toEqual(reps(8, 60));
    expect(bestSet([reps(8, 60), reps(6, 70)])).toEqual(reps(6, 70));
  });
  it("takes the most reps without a load, and the first of equals", () => {
    const [first, second] = [reps(12, null, "bodyweight"), reps(12, null, "bodyweight")];
    expect(bestSet([reps(8, null, "bodyweight"), first, second])).toBe(first);
  });
  it("takes the least assistance, then the most reps with it", () => {
    expect(bestSet([reps(10, 30, "assisted"), reps(5, 20, "assisted"), reps(6, 20, "assisted")])).toEqual(reps(6, 20, "assisted"));
  });
  it("takes the longest hold or distance", () => {
    const run = (amount: number) => ({ measure: "km" as const, amount: km(amount), loadKg: null, loadType: "distance" as const });
    expect(bestSet([run(1), run(3), run(2)])).toEqual(run(3));
  });
});
