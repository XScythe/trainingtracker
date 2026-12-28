// test-inputs: none
import fs from "node:fs";
import { measured, type Measure } from "../domain/set-prescription";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import enrichments from "../../assets/exercise-enrichment.json";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import { presetSettings } from "../domain/gym-profile";
import type { ExerciseEnrichment, LoadType, MovementPattern } from "../domain/exercise-enrichment";
import { createAppDataApi, type BundledExercise } from "./api";
import { migrateToLatest, openTestDatabase, seedAtOldVersion } from "./testing";
import { kg, km, type Kg } from "../domain/units";

const exercise = (
  name: string,
  loadType: LoadType = "external",
  extra: Partial<Pick<BundledExercise, "unilateral" | "movementPattern">> = {},
): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
  ...extra,
});
const cardio: { movementPattern: MovementPattern } = { movementPattern: "cardio" };
const library = [
  exercise("Bench Press"),
  exercise("Dip", "bodyweight"),
  exercise("Assisted Pull-up", "assisted"),
  exercise("Plank", "time"),
  exercise("Rowing Piece", "distance"),
  exercise("Split Squat", "external", { unilateral: true }),
  exercise("Single-leg Plank", "time", { unilateral: true }),
  exercise("Single-arm Dip", "bodyweight", { unilateral: true }),
  exercise("Treadmill", "distance", cardio),
  exercise("Cycling", "time", cardio),
];

const setup = () => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, library);
  api.createGymProfile(presetSettings("commercial"));
  return { db, api };
};

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("every Load Type round-trips through the Session", () => {
  const sets: [id: string, loadType: LoadType, measure: Measure, amount: number, loadKg: Kg | null][] = [
    ["Bench_Press", "external", "reps", 8, kg(82.5)],
    ["Dip", "bodyweight", "reps", 10, kg(20)], // weighted: added load
    ["Dip", "bodyweight", "reps", 12, null], // plain bodyweight
    ["Assisted_Pull-up", "assisted", "reps", 6, kg(25)], // assistance
    ["Plank", "time", "seconds", 45, null],
    ["Plank", "time", "seconds", 30, kg(10)], // weighted hold
    ["Rowing_Piece", "distance", "km", 2.5, null],
  ];

  it("keeps exactly what was entered, after the database is closed and reopened", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "load-types-"));
    tempDirs.push(dir);
    const file = path.join(dir, "trainingtracker.db");
    const db = openTestDatabase({ file });
    const api = createAppDataApi(db, library);
    const session = api.startSession();
    const added = new Map<string, ReturnType<typeof api.addSessionExercise>>();
    for (const [id, , measure, amount, loadKg] of sets) {
      const sessionExercise = added.get(id) ?? api.addSessionExercise(session.id, id);
      added.set(id, sessionExercise);
      api.recordSetLog(sessionExercise.id, { setType: "working", ...measured(measure, { amount }), loadKg, rir: null });
    }
    db.$client.close();

    const resumed = createAppDataApi(openTestDatabase({ file }), library).getUnfinishedSession();
    const logs = resumed?.exercises.flatMap((e) => e.setLogs.map((l) => [e.exerciseId, e.loadType, l.measure, l.amount, l.loadKg, l.side]));
    expect(logs).toEqual(sets.map(([id, loadType, measure, amount, loadKg]) => [id, loadType, measure, amount, loadKg, null]));
  });

  it("stores the added or assisted load as entered, never folded into a body weight", () => {
    const { api } = setup();
    const session = api.startSession();
    const dip = api.addSessionExercise(session.id, "Dip");
    const pullUp = api.addSessionExercise(session.id, "Assisted_Pull-up");
    expect(api.recordSetLog(dip.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null }).loadKg).toBe(20);
    expect(api.recordSetLog(pullUp.id, { setType: "working", measure: "reps", amount: 5, loadKg: kg(30), rir: null }).loadKg).toBe(30);
  });
});

describe("unilateral Exercises", () => {
  it("are logged per side, each with its own reps and load, of every Load Type", () => {
    const { api } = setup();
    const session = api.startSession();
    const squat = api.addSessionExercise(session.id, "Split_Squat");
    const hold = api.addSessionExercise(session.id, "Single-leg_Plank");
    const dip = api.addSessionExercise(session.id, "Single-arm_Dip");
    expect([squat, hold, dip].map((e) => e.unilateral)).toEqual([true, true, true]);

    api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: 2, side: "left" });
    api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(22.5), rir: 1, side: "right" });
    api.recordSetLog(hold.id, { setType: "working", measure: "seconds", amount: 40, loadKg: null, rir: null, side: "left" });
    api.recordSetLog(dip.id, { setType: "working", measure: "reps", amount: 3, loadKg: kg(5), rir: null, side: "right" });

    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs)).toMatchObject([
      [
        { side: "left", measure: "reps", amount: 10, loadKg: 20, rir: 2 },
        { side: "right", measure: "reps", amount: 8, loadKg: 22.5, rir: 1 },
      ],
      [{ side: "left", measure: "seconds", amount: 40, loadKg: null }],
      [{ side: "right", measure: "reps", amount: 3, loadKg: 5 }],
    ]);
  });

  it("need a side for every set", () => {
    const { api } = setup();
    const session = api.startSession();
    const squat = api.addSessionExercise(session.id, "Split_Squat");
    expect(() => api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: null })).toThrow(
      /side is required/,
    );
    expect(() =>
      api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: null, side: null }),
    ).toThrow(/side is required/);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toEqual([]);
  });

  it("are the only ones whose sets have a side", () => {
    const { api } = setup();
    const session = api.startSession();
    const bench = api.addSessionExercise(session.id, "Bench_Press");
    expect(bench.unilateral).toBe(false);
    expect(() =>
      api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null, side: "left" }),
    ).toThrow(/side is only for a unilateral/);
  });

  it("follow the Exercise as it was when added to the Session, even if it is edited afterwards", () => {
    const { api } = setup();
    const session = api.startSession();
    const squat = api.addSessionExercise(session.id, "Split_Squat");
    api.updateExercise("Split_Squat", { ...api.getExercise("Split_Squat")!, unilateral: false });
    expect(api.getSession(session.id)?.exercises[0].unilateral).toBe(true);
    expect(
      api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: null, side: "left" }).side,
    ).toBe("left");
  });

  it("copy from a Workout Template's Exercise Slot", () => {
    const { api } = setup();
    const program = api.createProgram({ name: "Legs", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Legs A");
    api.addExerciseSlot(template.id, "Split_Squat");
    const [squat] = api.startSession({ workoutTemplateId: template.id }).exercises;
    expect(squat.unilateral).toBe(true);
    expect(() => api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: null })).toThrow(
      /side is required/,
    );
  });
});

describe("Cardio Logs", () => {
  it("can be added to a Session from a Workout Template, with duration, distance and intensity", () => {
    const { api } = setup();
    const program = api.createProgram({ name: "Upper", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    api.addExerciseSlot(template.id, "Bench_Press");
    const session = api.startSession({ workoutTemplateId: template.id });
    expect(session.cardioLogs).toEqual([]);
    const log = api.addCardioLog(session.id, {
      exerciseId: "Treadmill",
      durationSeconds: 1500,
      distanceKm: km(4.2),
      intensity: "moderate",
    });
    expect(log).toMatchObject({
      exerciseId: "Treadmill",
      exerciseName: "Treadmill",
      durationSeconds: 1500,
      distanceKm: 4.2,
      intensity: "moderate",
    });
    expect(api.getSession(session.id)?.cardioLogs).toEqual([log]);
    expect(api.getSession(session.id)?.exercises.map((e) => e.exerciseId)).toEqual(["Bench_Press"]);
  });

  it("can be added to a freestyle Session, with or without a distance, in the order added", () => {
    const { api } = setup();
    const session = api.startSession();
    expect(session.workoutTemplateId).toBeNull();
    api.addCardioLog(session.id, { exerciseId: "Cycling", durationSeconds: 900, distanceKm: null, intensity: "easy" });
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: km(2), intensity: "vigorous" });
    expect(api.getSession(session.id)?.cardioLogs).toMatchObject([
      { exerciseName: "Cycling", durationSeconds: 900, distanceKm: null, intensity: "easy" },
      { exerciseName: "Treadmill", durationSeconds: 600, distanceKm: 2, intensity: "vigorous" },
    ]);
  });

  it("round-trip after the database is closed and reopened, and are kept in a finished Session", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cardio-"));
    tempDirs.push(dir);
    const file = path.join(dir, "trainingtracker.db");
    const db = openTestDatabase({ file });
    const api = createAppDataApi(db, library);
    const session = api.startSession();
    const log = api.addCardioLog(session.id, {
      exerciseId: "Treadmill",
      durationSeconds: 1500,
      distanceKm: km(4.2),
      intensity: "moderate",
    });
    db.$client.close();

    const reopened = createAppDataApi(openTestDatabase({ file }), library);
    expect(reopened.getUnfinishedSession()?.cardioLogs).toEqual([log]);
    reopened.finishSession(session.id);
    expect(reopened.getSession(session.id)?.cardioLogs).toEqual([log]);
  });

  it("are put right in a finished Session too, in their place, and only with what can be recorded", () => {
    const { api } = setup();
    const session = api.startSession();
    const entry = { exerciseId: "Cycling", durationSeconds: 900, distanceKm: null, intensity: "easy" } as const;
    const first = api.addCardioLog(session.id, entry);
    api.addCardioLog(session.id, { ...entry, durationSeconds: 60 });
    api.finishSession(session.id);
    api.excludeExercise("Cycling");
    api.updateCardioLog(first.id, { ...entry, durationSeconds: 1200 });
    api.updateCardioLog(first.id, { exerciseId: "Treadmill", durationSeconds: 1200, distanceKm: km(3), intensity: "vigorous" });
    const [changed, other] = api.getSession(session.id)!.cardioLogs;
    expect(changed).toEqual({
      ...first,
      exerciseId: "Treadmill",
      exerciseName: "Treadmill",
      durationSeconds: 1200,
      distanceKm: 3,
      intensity: "vigorous",
    });
    expect(other.durationSeconds).toBe(60);
    expect(() => api.updateCardioLog(first.id, entry)).toThrow("Excluded");
    expect(() => api.updateCardioLog(first.id, { ...entry, exerciseId: "Bench_Press" })).toThrow("not a cardio Exercise");
    expect(() => api.updateCardioLog(first.id, { ...entry, exerciseId: "Treadmill", durationSeconds: 0 })).toThrow("invalid Cardio Log");
    expect(() => api.updateCardioLog("gone", entry)).toThrow("no Cardio Log");
    expect(api.getSession(session.id)!.cardioLogs[0]).toEqual(changed);
  });

  it("are deleted, and put back as they were while their Session is there", () => {
    const { api } = setup();
    const session = api.startSession();
    for (const durationSeconds of [900, 60])
      api.addCardioLog(session.id, { exerciseId: "Cycling", durationSeconds, distanceKm: null, intensity: "easy" });
    const before = api.getSession(session.id)!.cardioLogs;
    const deleted = api.deleteCardioLog(before[0].id);
    expect(api.getSession(session.id)!.cardioLogs).toEqual([before[1]]);
    api.restoreCardioLog(deleted);
    expect(api.getSession(session.id)!.cardioLogs).toEqual(before);
    api.deleteCardioLog(before[0].id);
    api.discardSession(session.id);
    expect(() => api.restoreCardioLog(deleted)).toThrow("no Session");
  });

  it("are for cardio Exercises only, and never an Excluded one", () => {
    const { api } = setup();
    const session = api.startSession();
    const entry = { durationSeconds: 600, distanceKm: null, intensity: "easy" } as const;
    expect(() => api.addCardioLog(session.id, { ...entry, exerciseId: "Bench_Press" })).toThrow(/not a cardio Exercise/);
    expect(() => api.addCardioLog(session.id, { ...entry, exerciseId: "Nothing" })).toThrow(/no Exercise/);
    api.excludeExercise("Cycling");
    expect(() => api.addCardioLog(session.id, { ...entry, exerciseId: "Cycling" })).toThrow(/Excluded Exercise/);
    expect(api.getSession(session.id)?.cardioLogs).toEqual([]);
  });

  it("must be valid, and are saved only if so", () => {
    const { api } = setup();
    const session = api.startSession();
    const base = { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: null, intensity: "easy" } as const;
    expect(() => api.addCardioLog(session.id, { ...base, durationSeconds: 0 })).toThrow(/duration/);
    expect(() => api.addCardioLog(session.id, { ...base, distanceKm: km(-2) })).toThrow(/distance/);
    expect(() => api.addCardioLog(session.id, { ...base, intensity: "brutal" as never })).toThrow(/intensity/);
    expect(api.getSession(session.id)?.cardioLogs).toEqual([]);
  });

  it("go with a discarded Session, along with its Set Logs", () => {
    const { api } = setup();
    const session = api.startSession();
    const squat = api.addSessionExercise(session.id, "Split_Squat");
    api.recordSetLog(squat.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: null, side: "left" });
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: km(1), intensity: "easy" });
    api.discardSession(session.id);
    expect(api.getSession(session.id)).toBeNull();
    expect(api.getUnfinishedSession()).toBeNull();
    expect(() =>
      api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: km(1), intensity: "easy" }),
    ).toThrow(/no Session/);
    expect(api.startSession()).toMatchObject({ exercises: [], cardioLogs: [] });
  });

  it("are closed once the Session is finished", () => {
    const { api } = setup();
    const next = api.startSession();
    api.finishSession(next.id);
    expect(() =>
      api.addCardioLog(next.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: km(1), intensity: "easy" }),
    ).toThrow(/finished/);
  });

  it("keep their Exercise's id if it is later removed from the library", () => {
    const { api } = setup();
    const custom = api.createCustomExercise({
      name: "Sled Drag",
      movementPattern: "cardio",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: null,
      requiredEquipment: [],
      loadType: "time",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
    const session = api.startSession();
    api.addCardioLog(session.id, { exerciseId: custom.id, durationSeconds: 300, distanceKm: null, intensity: "vigorous" });
    expect(api.getSession(session.id)?.cardioLogs[0]).toMatchObject({ exerciseId: custom.id, exerciseName: "Sled Drag" });
  });
});

describe("migrating to the Load Type and Cardio Log schema", () => {
  type TestDatabase = ReturnType<typeof openTestDatabase>;
  /** The schema before this change. */
  const openOld = () => openTestDatabase({ version: 8 });
  const insertOldSession = (db: TestDatabase) =>
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', NULL, 'Freestyle', 1000)`);
  /** A Session Exercise as the schema before this change kept it: nothing says whether it is unilateral. */
  const insertOldExercise = (db: TestDatabase, id: string, position: number, exerciseId: string, loadType: LoadType = "external") =>
    db.run(sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type)
      VALUES (${id}, 's1', ${position}, ${exerciseId}, ${loadType})`);
  const set = { setType: "working", measure: "reps", amount: 10, loadKg: kg(20), rir: null } as const;

  /** An unfinished Session with a bilateral Exercise, and unilateral ones from a template, by hand and from a swap. */
  const populated = () => {
    const db = openOld();
    insertOldSession(db);
    insertOldExercise(db, "bench", 0, "Bench_Press");
    insertOldExercise(db, "squat", 1, "Split_Squat");
    insertOldExercise(db, "hold", 2, "Single-leg_Plank", "time");
    insertOldExercise(db, "out", 3, "Plank", "time");
    insertOldExercise(db, "in", 4, "Single-arm_Dip", "bodyweight");
    db.run(sql`UPDATE session_exercises SET exercise_slot_id = 'slot-1' WHERE id = 'squat'`);
    db.run(sql`UPDATE session_exercises SET status = 'swapped' WHERE id = 'out'`);
    db.run(sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, rir, recorded_at)
      VALUES ('l1', 'bench', 0, 'working', 'reps', 8, 60, 1, 2000), ('l2', 'squat', 0, 'working', 'reps', 10, 20, NULL, 3000)`);
    migrateToLatest(db);
    return createAppDataApi(db, library);
  };
  const resumed = (api: ReturnType<typeof createAppDataApi>, id: string) => api.getUnfinishedSession()!.exercises.find((e) => e.id === id)!;

  it("keeps recorded Set Logs as they were, with no side, and cardio ready to add", () => {
    const api = populated();
    expect(api.getUnfinishedSession()?.id).toBe("s1");
    expect(resumed(api, "bench").setLogs).toMatchObject([{ amount: 8, loadKg: 60, rir: 1, side: null }]);
    expect(resumed(api, "squat").setLogs).toMatchObject([{ amount: 10, loadKg: 20, rir: null, side: null }]);
    expect(api.getUnfinishedSession()?.cardioLogs).toEqual([]);
    expect(api.addCardioLog("s1", { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: null, intensity: "easy" })).toMatchObject({
      durationSeconds: 600,
    });
  });

  it("logs new sets of a resumed unilateral Exercise per side, with or without sets from before", () => {
    const api = populated();
    for (const id of ["squat", "hold", "in"]) {
      const before = resumed(api, id).setLogs;
      expect(resumed(api, id).unilateral).toBe(true);
      const entry = { ...set, ...measured(resumed(api, id).measure, { amount: set.amount }) };
      expect(() => api.recordSetLog(id, entry)).toThrow(/side is required/);
      api.recordSetLog(id, { ...entry, side: "left" });
      api.recordSetLog(id, { ...entry, side: "right" });
      expect(resumed(api, id).setLogs.map((l) => l.side)).toEqual([...before.map(() => null), "left", "right"]);
    }
  });

  it("keeps a resumed bilateral Exercise bilateral", () => {
    const api = populated();
    expect(resumed(api, "bench").unilateral).toBe(false);
    expect(() => api.recordSetLog("bench", { ...set, side: "left" })).toThrow(/only for a unilateral/);
    expect(api.recordSetLog("bench", set).side).toBeNull();
  });

  it("resolves every bundled unilateral Exercise, and no other bundled one", () => {
    const db = openOld();
    insertOldSession(db);
    const catalog = bundledExercises.map((e) => ({
      id: e.id,
      unilateral: (enrichments as Record<string, ExerciseEnrichment>)[e.id].unilateral,
    }));
    for (const [position, { id }] of catalog.entries()) insertOldExercise(db, `row-${position}`, position, id);
    migrateToLatest(db);
    const exercises = createAppDataApi(db).getUnfinishedSession()!.exercises;
    expect(catalog.filter((e) => e.unilateral).length).toBeGreaterThan(100);
    expect(exercises.map((e) => [e.exerciseId, e.unilateral])).toEqual(catalog.map((e) => [e.id, e.unilateral]));
  });

  it("resolves a Custom Exercise and an edited bundled one as the user has them, and a missing one as bilateral", () => {
    const db = openOld();
    const old = createAppDataApi(db, library);
    const edited = (name: string, unilateral: boolean) => ({
      name,
      movementPattern: "horizontal pull" as const,
      primaryMuscles: ["lats"],
      secondaryMuscles: [],
      equipment: null,
      requiredEquipment: [],
      loadType: "external" as const,
      unilateral,
      notes: "",
    });
    const custom = seedAtOldVersion(db, () => old.createCustomExercise({ ...edited("Landmine Row", true), photoUri: null }));
    seedAtOldVersion(db, () => old.updateExercise("Bench_Press", edited("Bench Press", true)));
    seedAtOldVersion(db, () => old.updateExercise("Split_Squat", edited("Split Squat", false)));
    insertOldSession(db);
    for (const [position, id] of [custom.id, "Bench_Press", "Split_Squat", "gone"].entries()) insertOldExercise(db, id, position, id);
    migrateToLatest(db);
    const api = createAppDataApi(db, library);
    expect(api.getUnfinishedSession()?.exercises.map((e) => e.unilateral)).toEqual([true, true, false, false]);
    expect(api.recordSetLog(custom.id, { ...set, side: "left" }).side).toBe("left");
    expect(api.recordSetLog("gone", set).side).toBeNull();
  });

  it("settles a resumed Exercise at its first new set, not at a rejected one, whatever the Exercise becomes later", () => {
    const api = populated();
    const edit = (unilateral: boolean) => api.updateExercise("Split_Squat", { ...api.getExercise("Split_Squat")!, unilateral });
    expect(() => api.recordSetLog("squat", set)).toThrow(/side is required/);
    edit(false);
    expect(resumed(api, "squat").unilateral).toBe(false);
    edit(true);
    api.recordSetLog("squat", { ...set, side: "left" });
    edit(false);
    expect(resumed(api, "squat").unilateral).toBe(true);
    expect(api.recordSetLog("squat", { ...set, side: "right" }).side).toBe("right");
  });
});

describe("a write that is given an id says what it counts", () => {
  const ids: Record<Measure, string> = { reps: "Bench_Press", seconds: "Plank", km: "Rowing_Piece" };
  const measures = Object.keys(ids) as Measure[];
  const mismatched = measures.flatMap((counts) => measures.filter((said) => said !== counts).map((said) => [counts, said] as const));
  const entry = (measure: Measure) => ({ setType: "working" as const, ...measured(measure, { amount: 3 }), loadKg: kg(20), rir: null });

  it.each(mismatched)("records nothing as %s when the entry says %s", (counts, said) => {
    const { api } = setup();
    const session = api.startSession();
    const added = api.addSessionExercise(session.id, ids[counts]);
    expect(() => api.recordSetLog(added.id, entry(said))).toThrow(`it counts ${counts}, not ${said}`);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toEqual([]);
  });

  it.each(mismatched)("leaves a Set Log of %s as it was when the edit says %s", (counts, said) => {
    const { api } = setup();
    const session = api.startSession();
    const log = api.recordSetLog(api.addSessionExercise(session.id, ids[counts]).id, entry(counts));
    expect(() => api.updateSetLog(log.id, entry(said))).toThrow(`it counts ${counts}, not ${said}`);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toEqual([log]);
  });

  it.each(mismatched)("leaves a Set Prescription of %s as it was when the save says %s", (counts, said) => {
    const { api } = setup();
    const template = api.addWorkoutTemplate(api.createProgram({ name: "P", goalProfile: "Strength" }).id, "A");
    const slot = api.addExerciseSlot(template.id, ids[counts]);
    const range = measured(said, { min: 4, max: 5 });
    expect(() => api.updateSetPrescription(slot.id, { sets: 9, ...range, rir: null, restSeconds: 60, loadKg: null })).toThrow(
      `it counts ${counts}, not ${said}`,
    );
    expect(api.listExerciseSlots(template.id)).toEqual([slot]);
  });
});
