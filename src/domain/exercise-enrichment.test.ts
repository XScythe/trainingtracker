import { describe, expect, it } from "vitest";
import { enrichmentProblems, type ExerciseEnrichment } from "./exercise-enrichment";

const ok: ExerciseEnrichment = {
  movementPattern: "squat",
  equipmentCategories: ["barbell"],
  loadType: "external",
  unilateral: false,
  cues: ["Brace"],
};

describe("enrichmentProblems", () => {
  it("accepts a complete enrichment", () => expect(enrichmentProblems(ok)).toEqual([]));
  it("flags missing enrichment", () => expect(enrichmentProblems(undefined)).toHaveLength(1));
  it("flags unknown values", () => {
    const bad = { ...ok, movementPattern: "wiggle", equipmentCategories: ["spoon"], loadType: "vibes" } as unknown as ExerciseEnrichment;
    expect(enrichmentProblems(bad)).toHaveLength(3);
  });
  it("flags empty equipment, cues and missing flag", () => {
    expect(enrichmentProblems({ ...ok, equipmentCategories: [], cues: [], unilateral: undefined as never })).toHaveLength(3);
  });
});
