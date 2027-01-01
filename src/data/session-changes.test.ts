import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { LOAD_TYPES } from "../domain/exercise-enrichment";
import { defaultSetPrescription, measureFor, measured } from "../domain/set-prescription";
import { createAppDataApi, type BundledExercise } from "./api";
import { migrateToLatest, openTestDatabase, seedAtOldVersion } from "./testing";
import { sessionReport } from "../domain/session-report";
import { slotBlocks } from "../domain/superset";
import { kg } from "../domain/units";

const exercise = (
  name: string,
  {
    equipment = "barbell",
    loadType = "external",
    movementPattern = "horizontal push",
    primaryMuscles = ["chest"],
  }: {
    equipment?: string;
    loadType?: LoadType;
    movementPattern?: string;
    primaryMuscles?: string[];
  } = {},
): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: [],
  movementPattern: movementPattern as BundledExercise["movementPattern"],
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});

const library = [
  exercise("Bench Press"),
  exercise("Dumbbell Press", { equipment: "dumbbell" }),
  exercise("Pec Deck", { equipment: "machine", movementPattern: "isolation" }),
  exercise("Push-up Hold", { equipment: "body only", loadType: "time" }),
  exercise("Barbell Row", {
    movementPattern: "horizontal pull",
    primaryMuscles: ["lats"],
  }),
  exercise("Plank", {
    equipment: "body only",
    loadType: "time",
    movementPattern: "core",
    primaryMuscles: ["abdominals"],
  }),
  exercise("Push-up", {
    equipment: "body only",
    loadType: "bodyweight",
    movementPattern: "vertical push",
    primaryMuscles: ["triceps"],
  }),
  exercise("Dip", {
    equipment: "body only",
    loadType: "bodyweight",
    movementPattern: "vertical push",
    primaryMuscles: ["triceps"],
  }),
  exercise("Assisted Pull-up", {
    equipment: "machine",
    loadType: "assisted",
    movementPattern: "vertical pull",
    primaryMuscles: ["lats"],
  }),
  exercise("Run", {
    equipment: "body only",
    loadType: "distance",
    movementPattern: "locomotion",
    primaryMuscles: ["quadriceps"],
  }),
];

/** Commercial gym; Upper A is Bench Press, Barbell Row, Plank. */
const setup = () => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, library);
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  for (const id of ["Bench_Press", "Barbell_Row", "Plank"]) api.addExerciseSlot(upper.id, id);
  const slots = api.listExerciseSlots(upper.id);
  api.updateSetPrescription(slots[0].id, { sets: 4, measure: "reps", min: 5, max: 8, rir: 2, restSeconds: 180, loadKg: kg(80) });
  return { db, api, upper };
};

const planOf = (api: ReturnType<typeof createAppDataApi>, sessionId: string) =>
  api.getSession(sessionId)!.exercises.map((e) => `${e.exerciseId}:${e.status}`);

describe("swapping an Exercise mid-Session", () => {
  it("replaces it for the rest of the Session, in its place and Superset, keeping the Set Prescription", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const swapped = api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press");
    expect(swapped).toMatchObject({
      exerciseId: "Dumbbell_Press",
      exerciseName: "Dumbbell Press",
      status: "active",
      prescription: { sets: 4, min: 5, max: 8, rir: 2, restSeconds: 180, loadKg: 80 },
      setLogs: [],
    });
    expect(planOf(api, session.id)).toEqual(["Bench_Press:swapped", "Dumbbell_Press:active", "Barbell_Row:active", "Plank:active"]);
  });

  it("keeps the Set Logs already recorded on the Exercise they were performed on", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const bench = session.exercises[0];
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 });
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 5, loadKg: kg(80), rir: 1 });
    const swapped = api.swapSessionExercise(bench.id, "Dumbbell_Press");
    api.recordSetLog(swapped.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(30), rir: 2 });
    const [before, after] = api.getSession(session.id)!.exercises;
    expect(before).toMatchObject({ exerciseId: "Bench_Press", status: "swapped" });
    expect(before.setLogs.map((l) => l.amount)).toEqual([6, 5]);
    expect(after.setLogs.map((l) => [l.amount, l.loadKg])).toEqual([[10, 30]]);
  });

  it("leaves the Workout Template untouched without the option", () => {
    const { api, upper } = setup();
    const before = api.listExerciseSlots(upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press");
    expect(api.listExerciseSlots(upper.id)).toEqual(before);
    expect(api.listExerciseSlots(upper.id)[0].exerciseId).toBe("Bench_Press");
  });

  it("rewrites the Exercise Slot's Exercise with the option, keeping its Set Prescription", () => {
    const { api, upper } = setup();
    const [slotBefore, ...otherSlots] = api.listExerciseSlots(upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press", { updateWorkoutTemplate: true });
    const [slotAfter, ...othersAfter] = api.listExerciseSlots(upper.id);
    expect(slotAfter).toEqual({ ...slotBefore, exerciseId: "Dumbbell_Press", exerciseName: "Dumbbell Press" });
    expect(othersAfter).toEqual(otherSlots);
    // A later Session follows the rewritten template; this one is already over.
    api.finishSession(session.id);
    expect(api.startSession({ workoutTemplateId: upper.id }).exercises[0]).toMatchObject({
      exerciseId: "Dumbbell_Press",
      prescription: { sets: 4, min: 5, max: 8, loadKg: 80 },
    });
  });

  it("can swap again, and the option then rewrites the same Exercise Slot", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press");
    api.swapSessionExercise(first.id, "Pec_Deck", { updateWorkoutTemplate: true });
    expect(planOf(api, session.id)).toEqual([
      "Bench_Press:swapped",
      "Dumbbell_Press:swapped",
      "Pec_Deck:active",
      "Barbell_Row:active",
      "Plank:active",
    ]);
    expect(api.listExerciseSlots(upper.id).map((s) => s.exerciseId)).toEqual(["Pec_Deck", "Barbell_Row", "Plank"]);
  });

  it("starts the Set Prescription again from the Goal Profile when the new Exercise counts a different measure", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const swapped = api.swapSessionExercise(session.exercises[0].id, "Push-up_Hold");
    expect(swapped).toMatchObject({ loadType: "time", measure: "seconds", prescription: { sets: 4, measure: "seconds", loadKg: null } });
    expect(swapped.prescription!.min).toBeGreaterThan(0);
  });

  it("follows the Exercise Slot's own Set Prescription when the option is used with a different measure", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const swapped = api.swapSessionExercise(session.exercises[0].id, "Push-up_Hold", { updateWorkoutTemplate: true });
    const slot = api.listExerciseSlots(upper.id)[0];
    expect(slot).toMatchObject({ exerciseId: "Push-up_Hold", measure: "seconds", sets: 4 });
    expect(swapped.prescription).toMatchObject({ sets: 4, measure: "seconds", min: slot.min, max: slot.max });
  });

  it("keeps the Superset of the Exercise it replaces", () => {
    const { api, upper } = setup();
    const [bench, row] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, row.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const swapped = api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press");
    expect(swapped.supersetId).toBe(session.exercises[0].supersetId);
    expect(swapped.supersetId).not.toBeNull();
  });

  it("swaps an Exercise added freestyle, but has no Workout Template to update", () => {
    const { api } = setup();
    const session = api.startSession();
    const added = api.addSessionExercise(session.id, "Bench_Press");
    expect(() => api.swapSessionExercise(added.id, "Dumbbell_Press", { updateWorkoutTemplate: true })).toThrow(/no Exercise Slot/);
    expect(planOf(api, session.id)).toEqual(["Bench_Press:active"]);
    const swapped = api.swapSessionExercise(added.id, "Dumbbell_Press");
    expect(swapped.prescription).toBeNull();
    expect(planOf(api, session.id)).toEqual(["Bench_Press:swapped", "Dumbbell_Press:active"]);
  });

  it("offers only Same Pattern and Same Muscles Alternatives of the active Gym Profile, never Excluded Exercises", () => {
    const { api } = setup();
    api.excludeExercise("Pec_Deck");
    const { samePattern, sameMuscles } = api.getAlternatives("Bench_Press");
    expect(samePattern.map((e) => e.id).sort()).toEqual(["Dumbbell_Press", "Push-up_Hold"]);
    expect(sameMuscles.map((e) => e.id)).toEqual(expect.arrayContaining(["Dumbbell_Press"]));
    expect(sameMuscles.map((e) => e.id)).not.toContain("Pec_Deck");
  });

  it("rejects an Excluded or unknown Exercise, the same Exercise, and an Exercise already swapped or skipped, and changes nothing", () => {
    const { api, upper } = setup();
    api.excludeExercise("Pec_Deck");
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    expect(() => api.swapSessionExercise(bench.id, "Pec_Deck")).toThrow(/Excluded Exercise/);
    expect(() => api.swapSessionExercise(bench.id, "Nope")).toThrow(/no Exercise/);
    expect(() => api.swapSessionExercise(bench.id, "Bench_Press")).toThrow(/same Exercise/);
    expect(() => api.swapSessionExercise("missing", "Dumbbell_Press")).toThrow(/no Session Exercise/);
    api.skipSessionExercise(row.id);
    expect(() => api.swapSessionExercise(row.id, "Dumbbell_Press")).toThrow(/not active/);
    api.swapSessionExercise(bench.id, "Dumbbell_Press");
    expect(() => api.swapSessionExercise(bench.id, "Push-up_Hold")).toThrow(/not active/);
    expect(planOf(api, session.id)).toEqual(["Bench_Press:swapped", "Dumbbell_Press:active", "Barbell_Row:skipped", "Plank:active"]);
  });

  it("is closed once the Session is finished", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    expect(() => api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press", { updateWorkoutTemplate: true })).toThrow(/finished/);
    expect(api.listExerciseSlots(upper.id)[0].exerciseId).toBe("Bench_Press");
  });
});

describe("adding and skipping Exercises mid-Session", () => {
  it("adds an Exercise at the end, active", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    expect(api.addSessionExercise(session.id, "Pec_Deck")).toMatchObject({ status: "active", prescription: null });
    expect(planOf(api, session.id).at(-1)).toBe("Pec_Deck:active");
  });

  it("records a skipped Exercise as skipped and keeps it, with any Set Logs already recorded", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 });
    api.skipSessionExercise(bench.id);
    api.skipSessionExercise(row.id);
    const after = api.getSession(session.id)!;
    expect(after.exercises.map((e) => e.status)).toEqual(["skipped", "skipped", "active"]);
    expect(after.exercises[0].setLogs).toHaveLength(1);
    expect(api.getUnfinishedSession()?.exercises).toHaveLength(3);
    // Finishing keeps the skips on the record.
    api.finishSession(session.id);
    expect(api.getSession(session.id)!.exercises.map((e) => e.status)).toEqual(["skipped", "skipped", "active"]);
  });

  it("records no more sets on a skipped or swapped-out Exercise", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    api.skipSessionExercise(row.id);
    api.swapSessionExercise(bench.id, "Dumbbell_Press");
    for (const id of [bench.id, row.id]) {
      expect(() => api.recordSetLog(id, { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: null })).toThrow(
        /not active/,
      );
    }
  });

  it("rejects skipping twice, an unknown Exercise, or in a finished Session", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    api.skipSessionExercise(bench.id);
    expect(() => api.skipSessionExercise(bench.id)).toThrow(/not active/);
    expect(() => api.skipSessionExercise("missing")).toThrow(/no Session Exercise/);
    api.finishSession(session.id);
    expect(() => api.skipSessionExercise(row.id)).toThrow(/finished/);
  });
});

describe("bringing a skipped Exercise back", () => {
  it("makes it active in its place, with its Set Logs", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench] = session.exercises;
    const set = { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 } as const;
    api.recordSetLog(bench.id, set);
    api.skipSessionExercise(bench.id);
    api.unskipSessionExercise(bench.id);
    expect(planOf(api, session.id)).toEqual(["Bench_Press:active", "Barbell_Row:active", "Plank:active"]);
    api.recordSetLog(bench.id, set);
    expect(api.getSession(session.id)!.exercises[0].setLogs).toHaveLength(2);
  });

  it("puts it back beside its Superset where that was moved away from it", () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Pec_Deck");
    const [bench, row] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, row.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [a, b, plank, deck] = session.exercises;
    api.skipSessionExercise(b.id);
    api.reorderSessionExercises(session.id, [plank.id, deck.id, a.id]);
    api.unskipSessionExercise(b.id);
    expect(planOf(api, session.id)).toEqual(["Plank:active", "Pec_Deck:active", "Bench_Press:active", "Barbell_Row:active"]);
    // Together, so the order can still be changed.
    api.reorderSessionExercises(session.id, [a.id, b.id, plank.id, deck.id]);
  });

  it("joins two Exercises of a Session, around one skipped, and splits them again", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row, plank] = session.exercises;
    api.skipSessionExercise(row.id);
    api.joinSessionSuperset(plank.id, bench.id);
    expect(planOf(api, session.id).filter((e) => e.endsWith("active"))).toEqual(["Plank:active", "Bench_Press:active"]);
    const joined = () => api.getSession(session.id)!.exercises.filter((e) => e.status === "active");
    expect(joined()[0].supersetId).not.toBeNull();
    expect(joined()[1].supersetId).toBe(joined()[0].supersetId);
    // The Workout Template is left as it was.
    expect(api.listExerciseSlots(upper.id).every((slot) => slot.supersetId === null)).toBe(true);
    api.splitSessionSuperset(session.id, joined()[0].supersetId!);
    expect(joined().every((e) => e.supersetId === null)).toBe(true);
  });

  it("is only for a skipped Exercise of an unfinished Session", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    expect(() => api.unskipSessionExercise(bench.id)).toThrow(/not skipped/);
    api.swapSessionExercise(bench.id, "Dumbbell_Press");
    expect(() => api.unskipSessionExercise(bench.id)).toThrow(/not skipped/);
    expect(() => api.unskipSessionExercise("missing")).toThrow(/no Session Exercise/);
    api.skipSessionExercise(row.id);
    api.finishSession(session.id);
    expect(() => api.unskipSessionExercise(row.id)).toThrow(/finished/);
  });
});

describe("reordering Exercises mid-Session", () => {
  const ids = (api: ReturnType<typeof createAppDataApi>, sessionId: string) =>
    api.getSession(sessionId)!.exercises.map((e) => e.exerciseId);

  it("puts the active Exercises in the given order, keeping their Set Logs and Set Prescriptions", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row, plank] = session.exercises;
    api.recordSetLog(row.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    api.reorderSessionExercises(session.id, [plank.id, row.id, bench.id]);
    const after = api.getSession(session.id)!;
    expect(after.exercises.map((e) => e.exerciseId)).toEqual(["Plank", "Barbell_Row", "Bench_Press"]);
    expect(after.exercises[1].setLogs).toHaveLength(1);
    expect(after.exercises[2].prescription).toMatchObject({ sets: 4, min: 5, max: 8 });
  });

  it("leaves skipped and swapped-out Exercises where they are among the others", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row, plank] = session.exercises;
    api.skipSessionExercise(row.id);
    api.reorderSessionExercises(session.id, [plank.id, bench.id]);
    expect(planOf(api, session.id)).toEqual(["Plank:active", "Barbell_Row:skipped", "Bench_Press:active"]);
    expect(ids(api, session.id)).toHaveLength(3);
  });

  it("orders a swapped-in Exercise like any other", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row, plank] = session.exercises;
    const swapped = api.swapSessionExercise(bench.id, "Dumbbell_Press");
    api.reorderSessionExercises(session.id, [row.id, plank.id, swapped.id]);
    expect(planOf(api, session.id).filter((p) => p.endsWith(":active"))).toEqual([
      "Barbell_Row:active",
      "Plank:active",
      "Dumbbell_Press:active",
    ]);
  });

  it("must name each active Exercise exactly once, and keep each Superset's Exercises adjacent", () => {
    const { api, upper } = setup();
    const [bench, row] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, row.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [a, b, c] = session.exercises;
    const before = planOf(api, session.id);
    expect(() => api.reorderSessionExercises(session.id, [a.id, b.id])).toThrow(/exactly once/);
    expect(() => api.reorderSessionExercises(session.id, [a.id, a.id, c.id])).toThrow(/exactly once/);
    expect(() => api.reorderSessionExercises(session.id, [a.id, c.id, b.id])).toThrow(/adjacent/);
    api.skipSessionExercise(a.id);
    expect(() => api.reorderSessionExercises(session.id, [a.id, b.id, c.id])).toThrow(/exactly once/);
    expect(planOf(api, session.id)).toEqual(before.map((p, i) => (i === 0 ? "Bench_Press:skipped" : p)));
    api.finishSession(session.id);
    expect(() => api.reorderSessionExercises(session.id, [b.id, c.id])).toThrow(/finished/);
  });
});

const PRESCRIPTION = JSON.stringify({
  sets: 3,
  measure: "reps",
  min: 5,
  max: 8,
  rir: null,
  restSeconds: 120,
  loadKg: 50,
});

describe("which Exercise Slot a Session Exercise can still update", () => {
  /** The Exercise Slot the swap can update, as the swap screen and the swap itself decide it. */
  const slotOf = (api: ReturnType<typeof createAppDataApi>, sessionId: string, index = 0) =>
    api.canUpdateExerciseSlot(api.getSession(sessionId)!.exercises[index].id);
  const tryUpdate = (api: ReturnType<typeof createAppDataApi>, sessionId: string, index = 0) =>
    api.swapSessionExercise(api.getSession(sessionId)!.exercises[index].id, "Dumbbell_Press", { updateWorkoutTemplate: true });

  const deletions: [string, (api: ReturnType<typeof createAppDataApi>, upper: { id: string; programId: string }) => void][] = [
    ["its Exercise Slot is deleted", (api, upper) => api.deleteExerciseSlot(api.listExerciseSlots(upper.id)[0].id)],
    ["its Workout Template is deleted", (api, upper) => api.deleteWorkoutTemplate(upper.id)],
    ["its Program is deleted", (api, upper) => api.deleteProgram(upper.programId)],
  ];

  it.each(deletions)(
    "has none once %s: not offered, and an update is refused instead of silently changing only the Session",
    (_, remove) => {
      const { api, upper } = setup();
      const session = api.startSession({ workoutTemplateId: upper.id });
      expect(slotOf(api, session.id)).toBe(true);
      remove(api, upper);
      expect(slotOf(api, session.id)).toBe(false);
      // The record of the Session keeps the link it was made with.
      expect(api.getSession(session.id)!.exercises[0].exerciseSlotId).not.toBeNull();
      const before = planOf(api, session.id);
      expect(() => tryUpdate(api, session.id)).toThrow(/no Exercise Slot to update/);
      expect(planOf(api, session.id)).toEqual(before);
      // The Session alone can still be changed.
      expect(api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press").status).toBe("active");
    },
  );

  it.each(deletions)("still has none on the Exercise swapped in after %s", (_, remove) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const swapped = api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press");
    expect(swapped.exerciseSlotId).not.toBeNull();
    remove(api, upper);
    expect(slotOf(api, session.id, 1)).toBe(false);
    expect(() =>
      api.swapSessionExercise(swapped.id, "Pec_Deck", {
        updateWorkoutTemplate: true,
      }),
    ).toThrow(/no Exercise Slot to update/);
  });

  it("is only the deleted slot's: the other Exercises of the template keep theirs", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.deleteExerciseSlot(api.listExerciseSlots(upper.id)[0].id);
    expect(api.getSession(session.id)!.exercises.map((e) => api.canUpdateExerciseSlot(e.id))).toEqual([false, true, true]);
    expect(tryUpdate(api, session.id, 1).exerciseId).toBe("Dumbbell_Press");
    expect(api.listExerciseSlots(upper.id).map((s) => s.exerciseId)).toEqual(["Dumbbell_Press", "Plank"]);
  });

  it("is refused, with nothing changed, when the slot is deleted between reading and writing", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const seen = api.getSession(session.id)!.exercises[0];
    expect(api.canUpdateExerciseSlot(seen.id)).toBe(true);
    api.deleteExerciseSlot(seen.exerciseSlotId!);
    expect(() =>
      api.swapSessionExercise(seen.id, "Dumbbell_Press", {
        updateWorkoutTemplate: true,
      }),
    ).toThrow(/no Exercise Slot to update/);
    expect(planOf(api, session.id)).toEqual(["Bench_Press:active", "Barbell_Row:active", "Plank:active"]);
  });

  describe("for a Session started before Exercise Slots were recorded", () => {
    /** An unfinished Session from before the migration, its Exercises copied from `slots` (Exercise ids) of one template. */
    const legacy = ({
      slots = ["Bench_Press", "Barbell_Row"],
      copies = slots,
      afterwards = () => {},
    }: {
      slots?: string[];
      copies?: (string | { added: string })[];
      afterwards?: (db: ReturnType<typeof openTestDatabase>, api: ReturnType<typeof createAppDataApi>, templateId: string) => void;
    } = {}) => {
      const db = openTestDatabase({ version: 7 });
      const before = createAppDataApi(db, library);
      before.createGymProfile(presetSettings("commercial"));
      const program = seedAtOldVersion(db, () => before.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" }));
      const template = seedAtOldVersion(db, () => before.addWorkoutTemplate(program.id, "Upper A"));
      seedAtOldVersion(db, () => {
        for (const id of slots) before.addExerciseSlot(template.id, id);
      });
      db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', ${template.id}, 'Upper A', 1000)`);
      for (const [i, copy] of copies.entries()) {
        const added = typeof copy !== "string";
        const exerciseId = added ? copy.added : copy;
        db.run(
          sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type, prescription) VALUES (${`e${i}`}, 's1', ${i}, ${exerciseId}, 'external', ${added ? null : PRESCRIPTION})`,
        );
      }
      const api0 = createAppDataApi(db, library);
      seedAtOldVersion(db, () => afterwards(db, api0, template.id));
      migrateToLatest(db);
      const api = createAppDataApi(db, library);
      return { api, template, session: api.getUnfinishedSession()! };
    };

    it("recovers the slot of a copy when the template still has exactly one slot for its Exercise", () => {
      const { api, template, session } = legacy();
      const slots = api.listExerciseSlots(template.id);
      expect(session.exercises.map((e) => e.exerciseSlotId)).toEqual(slots.map((s) => s.id));
      expect(session.exercises.map((e) => api.canUpdateExerciseSlot(e.id))).toEqual([true, true]);
      tryUpdate(api, session.id, 1);
      expect(api.listExerciseSlots(template.id).map((s) => s.exerciseId)).toEqual(["Bench_Press", "Dumbbell_Press"]);
    });

    it("recovers it again for the Exercise swapped in, which is not the slot's Exercise", () => {
      const { api, template, session } = legacy();
      const swapped = api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press");
      expect(swapped.exerciseSlotId).toBe(api.listExerciseSlots(template.id)[0].id);
    });

    it("recovers nothing for an Exercise added freestyle, even when a slot has the same Exercise", () => {
      const { api, session } = legacy({
        copies: ["Bench_Press", { added: "Barbell_Row" }],
      });
      expect(session.exercises.map((e) => api.canUpdateExerciseSlot(e.id))).toEqual([true, false]);
      expect(() => tryUpdate(api, session.id, 1)).toThrow(/no Exercise Slot to update/);
    });

    it("recovers nothing when the template has two slots for its Exercise (ambiguous)", () => {
      const { api, session, template } = legacy({
        slots: ["Bench_Press", "Bench_Press"],
        copies: ["Bench_Press", "Bench_Press"],
      });
      expect(session.exercises.map((e) => e.exerciseSlotId)).toEqual([null, null]);
      expect(() => tryUpdate(api, session.id)).toThrow(/no Exercise Slot to update/);
      expect(api.listExerciseSlots(template.id).map((s) => s.exerciseId)).toEqual(["Bench_Press", "Bench_Press"]);
    });

    it("recovers nothing when the Session has two copies of the Exercise but the template one slot (ambiguous)", () => {
      const { session } = legacy({
        slots: ["Bench_Press"],
        copies: ["Bench_Press", "Bench_Press"],
      });
      expect(session.exercises.map((e) => e.exerciseSlotId)).toEqual([null, null]);
    });

    it("recovers nothing for a copy whose slot has another Exercise now, or was deleted (missing)", () => {
      const edited = legacy({
        afterwards: (db) => db.run(sql`UPDATE exercise_slots SET exercise_id = 'Pec_Deck' WHERE exercise_id = 'Bench_Press'`),
      });
      expect(edited.session.exercises.map((e) => edited.api.canUpdateExerciseSlot(e.id))).toEqual([false, true]);
      const deleted = legacy({
        afterwards: (_db, api, templateId) => api.deleteExerciseSlot(api.listExerciseSlots(templateId)[1].id),
      });
      expect(deleted.session.exercises.map((e) => deleted.api.canUpdateExerciseSlot(e.id))).toEqual([true, false]);
    });

    it("recovers nothing when the Workout Template was deleted before the migration (missing)", () => {
      const { session } = legacy({
        afterwards: (_db, api, templateId) => api.deleteWorkoutTemplate(templateId),
      });
      expect(session.exercises.map((e) => e.exerciseSlotId)).toEqual([null, null]);
    });
  });
});

describe("migrating to the Session plan changes schema", () => {
  it("keeps a populated database: earlier Session Exercises stay active, with their Set Logs", () => {
    const db = openTestDatabase({ version: 7 });
    const before = createAppDataApi(db, library);
    before.createGymProfile(presetSettings("commercial"));
    const program = seedAtOldVersion(db, () => before.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" }));
    const template = seedAtOldVersion(db, () => before.addWorkoutTemplate(program.id, "Upper A"));
    seedAtOldVersion(db, () => before.addExerciseSlot(template.id, "Bench_Press"));
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', ${template.id}, 'Upper A', 1000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('e1', 's1', 0, 'Bench_Press', 'external')`,
    );
    db.run(
      sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, recorded_at) VALUES ('l1', 'e1', 0, 'working', 'reps', 8, 60, 1500)`,
    );
    migrateToLatest(db);
    const api = createAppDataApi(db, library);
    const resumed = api.getUnfinishedSession();
    expect(resumed?.exercises).toMatchObject([
      {
        exerciseId: "Bench_Press",
        status: "active",
        exerciseSlotId: null,
        setLogs: [{ amount: 8 }],
      },
    ]);
    expect(api.canUpdateExerciseSlot(resumed!.exercises[0].id)).toBe(false);
    expect(() =>
      api.swapSessionExercise(resumed!.exercises[0].id, "Dumbbell_Press", {
        updateWorkoutTemplate: true,
      }),
    ).toThrow(/no Exercise Slot to update/);
    expect(api.swapSessionExercise(resumed!.exercises[0].id, "Dumbbell_Press").status).toBe("active");
  });
});

describe("a swap's Set Prescription follows one pure policy", () => {
  const FIRST: Record<(typeof LOAD_TYPES)[number], string> = {
    external: "Bench_Press",
    bodyweight: "Push-up",
    assisted: "Assisted_Pull-up",
    time: "Push-up_Hold",
    distance: "Run",
  };
  const SECOND: Partial<Record<(typeof LOAD_TYPES)[number], string>> = {
    external: "Dumbbell_Press",
    bodyweight: "Dip",
    time: "Plank",
  };
  const pairs = LOAD_TYPES.flatMap((from) =>
    LOAD_TYPES.map((to) => [from, to, from === to ? SECOND[to] : FIRST[to]] as const).filter(([, , target]) => target !== undefined),
  );

  /** A Session whose only Exercise has an edited Set Prescription for `from`'s Load Type. */
  const start = (from: (typeof LOAD_TYPES)[number], gone: "none" | "template" | "program") => {
    const { api } = setup();
    const program = api.createProgram({
      name: "Other",
      goalProfile: "Strength",
    });
    const template = api.addWorkoutTemplate(program.id, "Day");
    api.addExerciseSlot(template.id, FIRST[from]);
    const slot = api.listExerciseSlots(template.id)[0];
    const reps = measureFor(from) === "reps";
    api.updateSetPrescription(slot.id, {
      sets: 4,
      ...measured(measureFor(from), { min: 5, max: 8 }),
      rir: 2,
      restSeconds: 180,
      loadKg: reps ? kg(80) : null,
    });
    const session = api.startSession({ workoutTemplateId: template.id });
    if (gone === "template") api.deleteWorkoutTemplate(template.id);
    if (gone === "program") api.deleteProgram(program.id);
    return { api, session };
  };

  it("covers every Load Type pair that has a second Exercise to swap to", () => {
    expect(pairs).toHaveLength(5 * 5 - 2 /* assisted, distance have no second Exercise */);
  });

  it.each(
    pairs.flatMap(([from, to, target]) => (["none", "template", "program"] as const).map((gone) => [from, to, target!, gone] as const)),
  )("%s to %s (%s), template %s", (from, to, target, gone) => {
    const { api, session } = start(from, gone);
    const old = session.exercises[0].prescription!;
    const swapped = api.swapSessionExercise(session.exercises[0].id, target);
    const goal = defaultSetPrescription("Strength", to, "intermediate");
    const expected = {
      // Identical Load Types: nothing about the Set Prescription changes, with or without the template.
      same: old,
      // Same measure: range kept, the load (a different quantity for another Load Type) cleared.
      sameMeasure: { ...old, loadKg: null },
      // New measure: starts again from the Goal Profile of the template.
      newMeasure: { ...old, measure: measureFor(to), min: goal.min, max: goal.max, loadKg: null },
      // New measure and no Goal Profile left to start from.
      noGoalProfile: null,
    };
    const kind =
      from === to ? "same" : measureFor(from) === measureFor(to) ? "sameMeasure" : gone === "none" ? "newMeasure" : "noGoalProfile";
    expect(swapped.prescription).toEqual(expected[kind]);
  });

  it("has none to follow for an Exercise added freestyle, with or without a template", () => {
    const { api, upper } = setup();
    for (const templateId of [upper.id, null]) {
      const session = api.startSession(templateId === null ? {} : { workoutTemplateId: templateId });
      const added = api.addSessionExercise(session.id, "Bench_Press");
      expect(api.swapSessionExercise(added.id, "Push-up_Hold").prescription).toBeNull();
      api.finishSession(session.id);
    }
  });
});

describe("removing an Exercise from an unfinished Session", () => {
  const set = { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 } as const;

  it("takes it and its Set Logs out of the Session, and not out of the Workout Template", () => {
    const { api, upper } = setup();
    const slots = api.listExerciseSlots(upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench] = session.exercises;
    api.recordSetLog(bench.id, set);
    api.removeSessionExercise(bench.id);
    expect(planOf(api, session.id)).toEqual(["Barbell_Row:active", "Plank:active"]);
    expect(api.listExerciseSlots(upper.id)).toEqual(slots);
    api.finishSession(session.id);
    expect(planOf(api, session.id)).toEqual(["Barbell_Row:active", "Plank:active"]);
    expect(api.listSessions()[0].exercises.map((e) => e.exerciseId)).toEqual(["Barbell_Row", "Plank"]);
    expect(api.getExerciseHistory("Bench_Press")).toEqual([]);
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
  });

  it("leaves the later suggestion to the sets that are left, as if they had never been logged", () => {
    const { api, upper } = setup();
    const finished = (amount: number, remove = false) => {
      const session = api.startSession({ workoutTemplateId: upper.id });
      api.recordSetLog(session.exercises[0].id, { ...set, amount });
      if (remove) api.removeSessionExercise(session.exercises[0].id);
      api.finishSession(session.id);
    };
    const suggested = () => {
      const session = api.startSession({ workoutTemplateId: upper.id });
      const suggestion = api.getProgressionSuggestion(session.exercises[0].id);
      api.discardSession(session.id);
      return suggestion;
    };
    finished(6);
    const before = suggested();
    finished(8, true);
    expect(suggested()).toEqual(before);
  });

  it("takes a skipped and a swapped-out one too", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    api.recordSetLog(row.id, set);
    api.skipSessionExercise(row.id);
    api.swapSessionExercise(bench.id, "Dumbbell_Press");
    api.removeSessionExercise(row.id);
    api.removeSessionExercise(bench.id);
    expect(planOf(api, session.id)).toEqual(["Dumbbell_Press:active", "Plank:active"]);
  });

  it("is put back as it was: its place, its sets in their order, its Superset and its status", () => {
    const { api, upper } = setup();
    const slots = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [slots[0].id, slots[1].id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    api.recordSetLog(row.id, set, 1000);
    const second = api.recordSetLog(row.id, { ...set, amount: 5 }, 2000);
    const third = api.recordSetLog(row.id, { ...set, amount: 4 }, 3000);
    api.placeSetLogs([
      { id: third.id, place: 1 },
      { id: second.id, place: 2 },
    ]);
    api.recordSetLog(bench.id, set, 4000);
    const before = api.getSession(session.id);
    const removed = api.removeSessionExercise(row.id);
    api.restoreSessionExercise(removed);
    expect(api.getSession(session.id)).toEqual(before);
  });

  it("is put back last where it was last, before one added since", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const removed = api.removeSessionExercise(session.exercises[2].id);
    api.addSessionExercise(session.id, "Pec_Deck");
    api.restoreSessionExercise(removed);
    expect(planOf(api, session.id)).toEqual(["Bench_Press:active", "Barbell_Row:active", "Plank:active", "Pec_Deck:active"]);
  });

  it("is put back beside its Superset where that moved meanwhile", () => {
    const { api, upper } = setup();
    const slots = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [slots[0].id, slots[1].id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row, plank] = session.exercises;
    const removed = api.removeSessionExercise(row.id);
    api.reorderSessionExercises(session.id, [plank.id, bench.id]);
    api.restoreSessionExercise(removed);
    expect(planOf(api, session.id)).toEqual(["Plank:active", "Bench_Press:active", "Barbell_Row:active"]);
    expect(api.getSession(session.id)!.exercises.map((e) => e.supersetId !== null)).toEqual([false, true, true]);
  });

  it("is only for an unfinished Session's Exercise", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row] = session.exercises;
    const removed = api.removeSessionExercise(bench.id);
    expect(() => api.removeSessionExercise(bench.id)).toThrow(/no Session Exercise/);
    api.finishSession(session.id);
    expect(() => api.removeSessionExercise(row.id)).toThrow(/finished/);
    expect(() => api.restoreSessionExercise(removed)).toThrow(/finished/);
  });
});

describe("putting a removed Exercise back after the plan was changed", () => {
  /** Upper A's three and Pec Deck, the first two a Superset. */
  const started = () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Pec_Deck");
    const slots = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [slots[0].id, slots[1].id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const rows = () => api.getSession(session.id)!.exercises;
    const ids = rows().map((e) => e.id);
    /** The active Exercises' names, those of a Superset joined. */
    const turns = () =>
      slotBlocks(rows().filter((e) => e.status === "active")).map((block) =>
        (block.kind === "slot" ? [block.slot] : block.slots).map((e) => e.exerciseId).join("+"),
      );
    return { api, id: session.id, ids, rows, turns };
  };

  it("keeps every row where it was on an Undo at once, also beside a skipped neighbour", () => {
    const { api, id, ids, rows } = started();
    const [bench, row, plank, pec] = ids;
    api.skipSessionExercise(bench);
    api.reorderSessionExercises(id, [plank, row, pec]);
    const before = rows();
    for (const { id: removedId } of before) {
      api.restoreSessionExercise(api.removeSessionExercise(removedId));
      expect(rows()).toEqual(before);
    }
  });

  it("stays beside its Superset where that was reordered", () => {
    const { api, id, ids, turns } = started();
    const [bench, row, plank, pec] = ids;
    const removed = api.removeSessionExercise(bench);
    api.reorderSessionExercises(id, [pec, row, plank]);
    api.restoreSessionExercise(removed);
    expect(turns()).toEqual(["Pec_Deck", "Bench_Press+Barbell_Row", "Plank"]);
  });

  it("goes after what its neighbour was swapped for, in their Superset", () => {
    const { api, ids, turns } = started();
    const [bench, row] = ids;
    const removed = api.removeSessionExercise(row);
    api.swapSessionExercise(bench, "Dumbbell_Press");
    api.restoreSessionExercise(removed);
    expect(turns()).toEqual(["Dumbbell_Press+Barbell_Row", "Plank", "Pec_Deck"]);
  });

  it("splits no Superset made meanwhile by adding and joining", () => {
    const { api, id, ids, turns } = started();
    const [bench, row] = ids;
    const removed = api.removeSessionExercise(row);
    const added = api.addSessionExercise(id, "Dip");
    api.joinSessionSuperset(bench, added.id);
    api.restoreSessionExercise(removed);
    expect(turns()).toEqual(["Bench_Press+Dip", "Barbell_Row", "Plank", "Pec_Deck"]);
  });
});

describe("finishing with an Exercise removed", () => {
  const set = { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 } as const;

  it.each(["to do", "skipped", "swapped out", "in a Superset"] as const)(
    "leaves one %s out of the Session Report, and the rotation moves on to the next Workout Template",
    (how) => {
      const { api, upper } = setup();
      const program = api.getActiveProgram()!;
      const lower = api.addWorkoutTemplate(program.id, "Lower A");
      api.addExerciseSlot(lower.id, "Pec_Deck");
      api.addWorkoutTemplate(program.id, "Upper B");
      const slots = api.listExerciseSlots(upper.id);
      if (how === "in a Superset") api.groupSuperset(upper.id, [slots[0].id, slots[1].id]);
      const session = api.startSession({ workoutTemplateId: upper.id });
      const [bench, row] = session.exercises;
      api.recordSetLog(bench.id, set);
      api.recordSetLog(row.id, { ...set, loadKg: kg(50) });
      if (how === "skipped") api.skipSessionExercise(bench.id);
      if (how === "swapped out") api.swapSessionExercise(bench.id, "Dumbbell_Press");
      api.removeSessionExercise(bench.id);
      api.finishSession(session.id);
      const report = sessionReport(api.getSession(session.id)!, null, null);
      expect(report.exercises.map((e) => e.exerciseId)).not.toContain("Bench_Press");
      expect([report.hardSets, report.volumeKg]).toEqual([1, 300]);
      expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    },
  );
});
