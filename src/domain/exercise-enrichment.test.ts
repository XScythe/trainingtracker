import { describe, expect, it } from "vitest";
import { enrichmentProblems, type ExerciseEnrichment } from "./exercise-enrichment";
import enrichments from "../../assets/exercise-enrichment.json";

const bundled = enrichments as Record<string, ExerciseEnrichment>;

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

describe("bundled enrichments", () => {
  it("treats box jumps as lower-body jumps, not pushes", () => {
    for (const id of ["Box_Jump_Multiple_Response", "Dumbbell_Seated_Box_Jump", "Front_Box_Jump", "Lateral_Box_Jump"]) {
      expect(bundled[id].movementPattern).toBe("squat");
    }
  });
  it("gives band assisted pull-ups the band and the pull-up bar", () => {
    expect(bundled["Band_Assisted_Pull-Up"].equipmentCategories).toEqual(["band", "pull-up bar"]);
  });
  it("requires the pull-up bar for pull-ups", () => {
    expect(bundled.Pullups.equipmentCategories).toContain("pull-up bar");
  });
  it("tells rope jumpers how to turn the rope and pace themselves", () => {
    expect(bundled.Rope_Jumping.cues.join(" ")).toMatch(/rope/i);
    expect(bundled.Rope_Jumping.cues.join(" ")).toMatch(/pace/i);
    expect(bundled.Rope_Jumping.cues.join(" ")).not.toMatch(/takeoff|landing|land/i);
  });
  it("marks hanging leg raises as repetitions, not a timed hold", () => {
    expect(bundled.Hanging_Leg_Raise.loadType).toBe("bodyweight");
  });
  it("marks weighted pull-ups as bodyweight with added load", () => {
    expect(bundled.Weighted_Pull_Ups.loadType).toBe("bodyweight");
  });
  it("marks glute kickbacks as unilateral", () => {
    expect(bundled.Glute_Kickback.unilateral).toBe(true);
  });
  it("tells pull-up users about the pull-up bar", () => {
    for (const id of ["Pullups", "Band_Assisted_Pull-Up"]) {
      expect(bundled[id].cues.join(" ")).toMatch(/pull-up bar/i);
    }
  });
  it("keeps incline push-up depth jumps as horizontal pushes", () => {
    expect(bundled["Incline_Push-Up_Depth_Jump"].movementPattern).toBe("horizontal push");
  });
  it("does not tell seated, rope or freehand jumps to swing the arms", () => {
    for (const id of ["Dumbbell_Seated_Box_Jump", "Freehand_Jump_Squat", "Rope_Jumping"]) {
      expect(bundled[id].cues.join(" ")).not.toMatch(/arm/i);
    }
  });
  it("marks weighted jump squats as external load", () => {
    expect(bundled.Weighted_Jump_Squat.loadType).toBe("external");
  });
  it("does not mark tricep kickbacks as unilateral", () => {
    expect(bundled.Tricep_Dumbbell_Kickback.unilateral).toBe(false);
  });
});
