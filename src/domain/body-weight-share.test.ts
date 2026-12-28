import { describe, expect, it } from "vitest";
import enrichments from "../../assets/exercise-enrichment.json";
import { bodyWeightShareOf, movedBodyWeightKg } from "./body-weight-share";
import type { ExerciseEnrichment } from "./exercise-enrichment";
import { sessionReport } from "./session-report";
import { kg } from "./units";

const bundled = enrichments as Record<string, ExerciseEnrichment>;

describe("the part of the body weight an Exercise moves", () => {
  it.each([
    ["Pullups", 1],
    ["Dips_-_Triceps_Version", 1],
    ["Pushups", 0.64],
    ["Incline_Push-Up", 0.5],
    ["Bodyweight_Squat", 0.9],
    ["Crunches", 0],
    ["Alternate_Heel_Touchers", 0],
    ["Front_Box_Jump", 0],
  ])("is, for %s, %d of it", (id, share) => {
    expect(bundled[id].loadType).toBe("bodyweight");
    expect(bodyWeightShareOf(bundled[id])).toBe(share);
  });

  it("is that of its Movement Pattern unless it has its own", () => {
    expect(bodyWeightShareOf({ movementPattern: "vertical pull" })).toBe(1);
    expect(bodyWeightShareOf({ movementPattern: "vertical pull", bodyWeightShare: 0 })).toBe(0);
  });

  it("is unknown while the body weight is", () => {
    expect(movedBodyWeightKg(null, { bodyWeightShare: 0.5 })).toBeNull();
    expect(movedBodyWeightKg(kg(80), { bodyWeightShare: 0.5 })).toBe(40);
    expect(movedBodyWeightKg(kg(80), {})).toBe(80);
  });
});

describe("the total volume of a Session", () => {
  const twenty = { setType: "working", measure: "reps", amount: 20, loadKg: null } as const;
  const volume = (bodyWeightShare: number, loadKg: number | null = null) =>
    sessionReport(
      {
        id: "s1",
        startedAt: 0,
        finishedAt: 1,
        exercises: [
          {
            exerciseId: "e",
            exerciseName: "E",
            loadType: "bodyweight",
            bodyWeightShare,
            setLogs: [{ ...twenty, loadKg: loadKg === null ? null : kg(loadKg) }],
          },
        ],
      } as never,
      null,
      kg(80),
    ).exercises[0].volumeKg;

  it("counts only what an Exercise moves of the body, and all that was added to it", () => {
    expect(volume(1)).toBe(1600);
    expect(volume(0.5)).toBe(800);
    expect(volume(0)).toBe(0);
    expect(volume(0, 10)).toBe(200);
  });
});
