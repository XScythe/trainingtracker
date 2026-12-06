import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import { createAppDataApi, type BundledExercise } from "./api";
import { migrateToLatest, openTestDatabase } from "./testing";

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
  const sets: [id: string, loadType: LoadType, measure: string, amount: number, loadKg: number | null][] = [
    ["Bench_Press", "external", "reps", 8, 82.5],
    ["Dip", "bodyweight", "reps", 10, 20], // weighted: added load
    ["Dip", "bodyweight", "reps", 12, null], // plain bodyweight
    ["Assisted_Pull-up", "assisted", "reps", 6, 25], // assistance
    ["Plank", "time", "seconds", 45, null],
    ["Plank", "time", "seconds", 30, 10], // weighted hold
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
    for (const [id, , , amount, loadKg] of sets) {
      const sessionExercise = added.get(id) ?? api.addSessionExercise(session.id, id);
      added.set(id, sessionExercise);
      api.recordSetLog(sessionExercise.id, { setType: "working", amount, loadKg, rir: null });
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
    expect(api.recordSetLog(dip.id, { setType: "working", amount: 8, loadKg: 20, rir: null }).loadKg).toBe(20);
    expect(api.recordSetLog(pullUp.id, { setType: "working", amount: 5, loadKg: 30, rir: null }).loadKg).toBe(30);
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

    api.recordSetLog(squat.id, { setType: "working", amount: 10, loadKg: 20, rir: 2, side: "left" });
    api.recordSetLog(squat.id, { setType: "working", amount: 8, loadKg: 22.5, rir: 1, side: "right" });
    api.recordSetLog(hold.id, { setType: "working", amount: 40, loadKg: null, rir: null, side: "left" });
    api.recordSetLog(dip.id, { setType: "working", amount: 3, loadKg: 5, rir: null, side: "right" });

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
    expect(() => api.recordSetLog(squat.id, { setType: "working", amount: 10, loadKg: 20, rir: null })).toThrow(/side is required/);
    expect(() => api.recordSetLog(squat.id, { setType: "working", amount: 10, loadKg: 20, rir: null, side: null })).toThrow(
      /side is required/,
    );
    expect(api.getSession(session.id)?.exercises[0].setLogs).toEqual([]);
  });

  it("are the only ones whose sets have a side", () => {
    const { api } = setup();
    const session = api.startSession();
    const bench = api.addSessionExercise(session.id, "Bench_Press");
    expect(bench.unilateral).toBe(false);
    expect(() => api.recordSetLog(bench.id, { setType: "working", amount: 8, loadKg: 60, rir: null, side: "left" })).toThrow(
      /side is only for a unilateral/,
    );
  });

  it("follow the Exercise as it was when added to the Session, even if it is edited afterwards", () => {
    const { api } = setup();
    const session = api.startSession();
    const squat = api.addSessionExercise(session.id, "Split_Squat");
    api.updateExercise("Split_Squat", { ...api.getExercise("Split_Squat")!, unilateral: false });
    expect(api.getSession(session.id)?.exercises[0].unilateral).toBe(true);
    expect(api.recordSetLog(squat.id, { setType: "working", amount: 10, loadKg: 20, rir: null, side: "left" }).side).toBe("left");
  });

  it("copy from a Workout Template's Exercise Slot", () => {
    const { api } = setup();
    const program = api.createProgram({ name: "Legs", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Legs A");
    api.addExerciseSlot(template.id, "Split_Squat");
    const [squat] = api.startSession({ workoutTemplateId: template.id }).exercises;
    expect(squat.unilateral).toBe(true);
    expect(() => api.recordSetLog(squat.id, { setType: "working", amount: 10, loadKg: 20, rir: null })).toThrow(/side is required/);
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
    const log = api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 1500, distanceKm: 4.2, intensity: "moderate" });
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
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: 2, intensity: "vigorous" });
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
    const log = api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 1500, distanceKm: 4.2, intensity: "moderate" });
    db.$client.close();

    const reopened = createAppDataApi(openTestDatabase({ file }), library);
    expect(reopened.getUnfinishedSession()?.cardioLogs).toEqual([log]);
    reopened.finishSession(session.id);
    expect(reopened.getSession(session.id)?.cardioLogs).toEqual([log]);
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
    expect(() => api.addCardioLog(session.id, { ...base, distanceKm: -2 })).toThrow(/distance/);
    expect(() => api.addCardioLog(session.id, { ...base, intensity: "brutal" as never })).toThrow(/intensity/);
    expect(api.getSession(session.id)?.cardioLogs).toEqual([]);
  });

  it("are closed once the Session is finished, and go with a discarded Session", () => {
    const { db, api } = setup();
    const session = api.startSession();
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: 1, intensity: "easy" });
    api.discardSession(session.id);
    expect(db.all(sql`SELECT * FROM cardio_logs`)).toEqual([]);

    const next = api.startSession();
    api.finishSession(next.id);
    expect(() => api.addCardioLog(next.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: 1, intensity: "easy" })).toThrow(
      /finished/,
    );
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
  it("keeps recorded Set Logs as they were, with no side, and Session Exercises as not unilateral", () => {
    const db = openTestDatabase({ version: 7 });
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', NULL, 'Freestyle', 1000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('e1', 's1', 0, 'Bench_Press', 'external')`,
    );
    db.run(sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, rir, recorded_at)
      VALUES ('l1', 'e1', 0, 'working', 'reps', 8, 60, 1, 2000)`);
    migrateToLatest(db);

    const api = createAppDataApi(db, library);
    const resumed = api.getUnfinishedSession();
    expect(resumed?.id).toBe("s1");
    expect(resumed?.exercises[0]).toMatchObject({ unilateral: false, setLogs: [{ amount: 8, loadKg: 60, rir: 1, side: null }] });
    expect(resumed?.cardioLogs).toEqual([]);
    expect(api.addCardioLog("s1", { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: null, intensity: "easy" })).toMatchObject({
      durationSeconds: 600,
    });
  });
});
