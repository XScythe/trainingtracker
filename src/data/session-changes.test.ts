import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise } from "./api";
import { migrateToLatest, openTestDatabase } from "./testing";

const exercise = (
  name: string,
  {
    equipment = "barbell",
    loadType = "external",
    movementPattern = "horizontal push",
    primaryMuscles = ["chest"],
  }: { equipment?: string; loadType?: LoadType; movementPattern?: string; primaryMuscles?: string[] } = {},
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
  exercise("Barbell Row", { movementPattern: "horizontal pull", primaryMuscles: ["lats"] }),
  exercise("Plank", { equipment: "body only", loadType: "time", movementPattern: "core", primaryMuscles: ["abdominals"] }),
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
  api.updateSetPrescription(slots[0].id, { sets: 4, min: 5, max: 8, rir: 2, restSeconds: 180, loadKg: 80 });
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
    api.recordSetLog(bench.id, { setType: "working", amount: 6, loadKg: 80, rir: 2 });
    api.recordSetLog(bench.id, { setType: "working", amount: 5, loadKg: 80, rir: 1 });
    const swapped = api.swapSessionExercise(bench.id, "Dumbbell_Press");
    api.recordSetLog(swapped.id, { setType: "working", amount: 10, loadKg: 30, rir: 2 });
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

  it("only changes the Session when the Exercise Slot has been deleted from the template since", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.deleteExerciseSlot(api.listExerciseSlots(upper.id)[0].id);
    api.swapSessionExercise(session.exercises[0].id, "Dumbbell_Press", { updateWorkoutTemplate: true });
    expect(api.listExerciseSlots(upper.id).map((s) => s.exerciseId)).toEqual(["Barbell_Row", "Plank"]);
    expect(planOf(api, session.id)[1]).toBe("Dumbbell_Press:active");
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
    api.recordSetLog(bench.id, { setType: "working", amount: 6, loadKg: 80, rir: 2 });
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
      expect(() => api.recordSetLog(id, { setType: "working", amount: 6, loadKg: 80, rir: null })).toThrow(/not active/);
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

describe("reordering Exercises mid-Session", () => {
  const ids = (api: ReturnType<typeof createAppDataApi>, sessionId: string) =>
    api.getSession(sessionId)!.exercises.map((e) => e.exerciseId);

  it("puts the active Exercises in the given order, keeping their Set Logs and Set Prescriptions", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, row, plank] = session.exercises;
    api.recordSetLog(row.id, { setType: "working", amount: 8, loadKg: 60, rir: null });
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

describe("migrating to the Session plan changes schema", () => {
  it("keeps a populated database: earlier Session Exercises stay active, with no Exercise Slot to update", () => {
    const db = openTestDatabase({ version: 7 });
    const before = createAppDataApi(db, library);
    const { upper } = (() => {
      before.createGymProfile(presetSettings("commercial"));
      const program = before.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
      const template = before.addWorkoutTemplate(program.id, "Upper A");
      before.addExerciseSlot(template.id, "Bench_Press");
      return { upper: template };
    })();
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', ${upper.id}, 'Upper A', 1000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('e1', 's1', 0, 'Bench_Press', 'external')`,
    );
    db.run(
      sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, recorded_at) VALUES ('l1', 'e1', 0, 'working', 'reps', 8, 60, 1500)`,
    );
    migrateToLatest(db);
    const api = createAppDataApi(db, library);
    const resumed = api.getUnfinishedSession();
    expect(resumed?.exercises).toMatchObject([{ exerciseId: "Bench_Press", status: "active", setLogs: [{ amount: 8 }] }]);
    expect(() => api.swapSessionExercise(resumed!.exercises[0].id, "Dumbbell_Press", { updateWorkoutTemplate: true })).toThrow(
      /no Exercise Slot/,
    );
    expect(api.swapSessionExercise(resumed!.exercises[0].id, "Dumbbell_Press").status).toBe("active");
  });
});
