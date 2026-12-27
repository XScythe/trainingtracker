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
  it("cues the trunk for what bends it, not the elbows of a row", () => {
    const row = bundled.Bent_Over_Barbell_Row.cues;
    for (const id of ["Air_Bike", "Bottoms_Up", "Cocoons", "Hanging_Pike", "Mountain_Climbers", "Butt-Ups", "Crunches"]) {
      expect(bundled[id].cues).not.toEqual(row);
      expect(bundled[id].movementPattern).toBe("isolation");
    }
    expect(bundled.Alternate_Heel_Touchers.cues.join(" ")).toMatch(/side to side/);
  });
  it("counts the reps of a clean or snatch from the hang, and the time of a hold", () => {
    for (const id of ["Hang_Clean", "Hang_Snatch", "Kettlebell_Hang_Clean"]) expect(bundled[id].loadType).toBe("external");
    for (const id of ["Side_Bridge", "Plank", "Plate_Pinch"]) expect(bundled[id].loadType).toBe("time");
  });
  it("takes a dip and a muscle-up as done with the body's own weight", () => {
    for (const id of ["Dips_-_Chest_Version", "Ring_Dips", "Muscle_Up"]) expect(bundled[id].loadType).toBe("bodyweight");
  });
  it("takes sides done in turn within a set as one set, and a set of one arm as one side's", () => {
    for (const id of ["Alternate_Heel_Touchers", "Alternate_Hammer_Curl"]) expect(bundled[id].unilateral).toBe(false);
    for (const id of ["One-Arm_Dumbbell_Row", "Dumbbell_Lunges"]) expect(bundled[id].unilateral).toBe(true);
    for (const id of ["Alternate_Heel_Touchers", "Russian_Twist"]) expect(bundled[id].alternating).toBe(true);
    for (const e of Object.values(bundled)) expect(e.alternating && e.unilateral).toBeFalsy();
  });
});
