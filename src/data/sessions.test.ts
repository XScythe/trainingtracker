import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import { SET_TYPES } from "../domain/set-log";
import type { LoadType } from "../domain/exercise-enrichment";
import { createAppDataApi, type BundledExercise } from "./api";
import * as schema from "./schema";
import { migrateToLatest, openTestDatabase } from "./testing";

const exercise = (name: string, loadType: LoadType = "external"): BundledExercise => ({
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
});
const library = [exercise("Bench Press"), exercise("Barbell Row"), exercise("Plank", "time"), exercise("Rowing", "distance")];

/** A Program with Upper A (Bench Press, Barbell Row) and Lower A (Plank), and a Gym Profile. */
const seed = (api: ReturnType<typeof createAppDataApi>) => {
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Barbell_Row");
  api.addExerciseSlot(lower.id, "Plank");
  return { program, upper, lower };
};

const setup = () => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, library);
  return { db, api, ...seed(api) };
};

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("Session persistence", () => {
  it("keeps a Session with recorded Set Logs when the database is closed and reopened", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sessions-"));
    tempDirs.push(dir);
    const file = path.join(dir, "trainingtracker.db");
    const db = openTestDatabase({ file });
    const api = createAppDataApi(db, library);
    const { upper } = seed(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench] = session.exercises;
    api.recordSetLog(bench.id, { setType: "warm-up", amount: 10, loadKg: 40, rir: null });
    api.recordSetLog(bench.id, { setType: "working", amount: 8, loadKg: 60, rir: 2 });
    db.$client.close();

    const reopened = createAppDataApi(openTestDatabase({ file }), library);
    const resumed = reopened.getUnfinishedSession();
    expect(resumed?.id).toBe(session.id);
    expect(resumed?.title).toBe("Upper A");
    expect(resumed?.exercises.map((e) => e.exerciseName)).toEqual(["Bench Press", "Barbell Row"]);
    expect(resumed?.exercises[0].setLogs).toMatchObject([
      { setType: "warm-up", measure: "reps", amount: 10, loadKg: 40, rir: null },
      { setType: "working", measure: "reps", amount: 8, loadKg: 60, rir: 2 },
    ]);
    expect(resumed?.exercises[1].setLogs).toEqual([]);
  });
});

describe("Rest Timer persistence", () => {
  it("stores when the rest ends, which a reopened database still has", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sessions-"));
    tempDirs.push(dir);
    const file = path.join(dir, "trainingtracker.db");
    const db = openTestDatabase({ file });
    const api = createAppDataApi(db, library);
    const { upper } = seed(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    expect(session.restEndsAt).toBeNull();
    api.setRestEndsAt(session.id, 123_456);
    expect(api.getSession(session.id)?.restEndsAt).toBe(123_456);
    db.$client.close();

    const reopened = createAppDataApi(openTestDatabase({ file }), library);
    expect(reopened.getUnfinishedSession()?.restEndsAt).toBe(123_456);
    reopened.setRestEndsAt(session.id, null);
    expect(reopened.getSession(session.id)?.restEndsAt).toBeNull();
  });

  it("only exists while the Session is unfinished, and finishing clears it", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.setRestEndsAt(session.id, 5000);
    api.finishSession(session.id);
    expect(api.getSession(session.id)?.restEndsAt).toBeNull();
    expect(() => api.setRestEndsAt(session.id, 5000)).toThrow(RangeError);
    expect(() => api.setRestEndsAt("nope", 5000)).toThrow(RangeError);
  });
});

describe("starting a Session", () => {
  it("from a Workout Template copies its Exercise Slots in order, with Set Prescriptions and Supersets", () => {
    const { api, upper } = setup();
    const supersetId = api.groupSuperset(
      upper.id,
      api.listExerciseSlots(upper.id).map((s) => s.id),
    );
    const session = api.startSession({ workoutTemplateId: upper.id });
    expect(session).toMatchObject({ workoutTemplateId: upper.id, title: "Upper A", endedAt: null });
    expect(session.exercises).toMatchObject([
      // Hypertrophy, intermediate: 6-15 reps, rest 2-3 min (midpoint 2:30).
      {
        exerciseId: "Bench_Press",
        measure: "reps",
        supersetId,
        prescription: { sets: 3, measure: "reps", min: 6, max: 15, rir: null, restSeconds: 150, loadKg: null },
        setLogs: [],
      },
      { exerciseId: "Barbell_Row", supersetId },
    ]);
  });

  it("freestyle starts empty and takes Exercises from the library as you go, measured by Load Type", () => {
    const { api } = setup();
    const session = api.startSession();
    expect(session).toMatchObject({ workoutTemplateId: null, title: "Freestyle", exercises: [] });
    api.addSessionExercise(session.id, "Plank");
    const rowing = api.addSessionExercise(session.id, "Rowing");
    expect(rowing).toMatchObject({ exerciseName: "Rowing", measure: "km", prescription: null, supersetId: null });
    api.recordSetLog(rowing.id, { setType: "working", amount: 2.5, loadKg: null, rir: null });
    expect(api.getSession(session.id)?.exercises).toMatchObject([
      { exerciseName: "Plank", measure: "seconds", setLogs: [] },
      { exerciseName: "Rowing", setLogs: [{ measure: "km", amount: 2.5 }] },
    ]);
  });

  it("never adds an Excluded Exercise", () => {
    const { api } = setup();
    api.excludeExercise("Plank");
    const session = api.startSession();
    expect(() => api.addSessionExercise(session.id, "Plank")).toThrow(/Excluded Exercise/);
  });

  it("can switch the active Gym Profile", () => {
    const { api } = setup();
    const home = api.createGymProfile(presetSettings("home-dumbbells"));
    api.startSession({ gymProfileId: home.id });
    expect(api.getActiveGymProfile()?.id).toBe(home.id);
  });
});

describe("the unfinished Session", () => {
  it("is at most one: another cannot start until it is finished or discarded", () => {
    const { api, upper } = setup();
    expect(api.getUnfinishedSession()).toBeNull();
    const first = api.startSession({ workoutTemplateId: upper.id });
    expect(() => api.startSession()).toThrow(/already unfinished/);
    api.finishSession(first.id);
    expect(api.getUnfinishedSession()).toBeNull();
    const second = api.startSession();
    expect(api.getUnfinishedSession()?.id).toBe(second.id);
    api.discardSession(second.id);
    expect(api.getUnfinishedSession()).toBeNull();
    expect(api.getSession(second.id)).toBeNull();
    expect(api.getSession(first.id)?.endedAt).toEqual(expect.any(Number));
  });

  it("is the only one the database allows", () => {
    const { db, api } = setup();
    api.startSession();
    expect(() => db.insert(schema.sessions).values({ id: "other", startedAt: 1 }).run()).toThrow(/UNIQUE/);
  });
});

describe("recording a Set Log", () => {
  it("rejects an invalid Set Log and saves nothing", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const bench = session.exercises[0];
    expect(() => api.recordSetLog(bench.id, { setType: "working", amount: 8, loadKg: 60, rir: 6 })).toThrow(/RIR/);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toEqual([]);
  });

  it("needs a load for an external-weight Exercise, for every Set Type, in either weight unit, from every start", () => {
    for (const unit of ["kg", "lb"] as const) {
      const { api, upper } = setup();
      api.setWeightUnit(unit);
      const starts = [
        () => api.startSession({ workoutTemplateId: upper.id }).exercises,
        () => [api.addSessionExercise(api.startSession().id, "Bench_Press")],
      ];
      for (const start of starts) {
        const exercises = start();
        for (const sessionExercise of exercises) {
          expect(sessionExercise.loadType).toBe("external");
          for (const setType of SET_TYPES) {
            expect(() => api.recordSetLog(sessionExercise.id, { setType, amount: 8, loadKg: null, rir: null })).toThrow(/load is required/);
          }
          expect(api.recordSetLog(sessionExercise.id, { setType: "warm-up", amount: 8, loadKg: 0, rir: null }).loadKg).toBe(0);
        }
        const session = api.getUnfinishedSession()!;
        expect(session.exercises.map((e) => e.setLogs.map((l) => l.loadKg))).toEqual(exercises.map(() => [0]));
        api.finishSession(session.id);
      }
    }
  });

  it("allows no load where the Load Type has none to give: bodyweight, assisted, time and distance", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [
      exercise("Pull-up", "bodyweight"),
      exercise("Assisted Dip", "assisted"),
      exercise("Plank", "time"),
      exercise("Rowing", "distance"),
    ]);
    const session = api.startSession();
    const amounts = { "Pull-up": 8, Assisted_Dip: 8, Plank: 45, Rowing: 2.5 };
    for (const [id, amount] of Object.entries(amounts)) {
      const added = api.addSessionExercise(session.id, id);
      api.recordSetLog(added.id, { setType: "working", amount, loadKg: null, rir: null });
    }
    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs[0].loadKg)).toEqual([null, null, null, null]);
  });

  it("is closed once the Session is finished", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    expect(() => api.recordSetLog(session.exercises[0].id, { setType: "working", amount: 8, loadKg: 60, rir: null })).toThrow(/finished/);
    expect(() => api.finishSession(session.id)).toThrow(/finished/);
  });
});

describe("finishing a Session", () => {
  it("advances Next Up", () => {
    const { api, upper, lower } = setup();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
    api.finishSession(session.id);
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
  });

  it("leaves the finished Session unchanged when its Workout Template is edited afterwards", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", amount: 10, loadKg: 62.5, rir: 1 });
    api.finishSession(session.id);
    const finished = api.getSession(session.id);

    const [bench, row] = api.listExerciseSlots(upper.id);
    api.updateSetPrescription(bench.id, { sets: 5, min: 3, max: 5, rir: 2, restSeconds: 240, loadKg: 100 });
    api.deleteExerciseSlot(row.id);
    api.addExerciseSlot(upper.id, "Plank");
    api.renameWorkoutTemplate(upper.id, "Push");

    expect(api.getSession(session.id)).toEqual(finished);
    expect(finished?.title).toBe("Upper A");
    expect(finished?.exercises.map((e) => e.exerciseId)).toEqual(["Bench_Press", "Barbell_Row"]);
    expect(finished?.exercises[0].prescription).toMatchObject({ sets: 3, min: 6, max: 15 });
  });
});

describe("migrating to the Session schema", () => {
  it("keeps earlier Sessions as finished, so Next Up still follows them and a new Session can start", () => {
    const db = openTestDatabase({ version: 6 });
    const before = createAppDataApi(db, library);
    const { upper, lower } = seed(before);
    db.run(sql`INSERT INTO sessions (id, workout_template_id, started_at) VALUES ('old1', ${upper.id}, 1000), ('old2', ${upper.id}, 2000)`);
    migrateToLatest(db);
    const api = createAppDataApi(db, library);
    expect(api.getSession("old2")).toMatchObject({ title: "", startedAt: 2000, endedAt: 2000, exercises: [] });
    expect(api.getUnfinishedSession()).toBeNull();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    expect(api.startSession({ workoutTemplateId: lower.id }).title).toBe("Lower A");
  });
});

describe("migrating to the Rest Timer schema", () => {
  it("keeps an unfinished Session with its Set Logs, now without a running rest", () => {
    const db = openTestDatabase({ version: 7 });
    const { upper } = seed(createAppDataApi(db, library));
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('live', ${upper.id}, 'Upper A', 1000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('se1', 'live', 0, 'Bench_Press', 'external')`,
    );
    db.run(
      sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, rir, recorded_at) VALUES ('sl1', 'se1', 0, 'working', 'reps', 8, 60, 2, 1500)`,
    );
    migrateToLatest(db);
    const resumed = createAppDataApi(db, library).getUnfinishedSession();
    expect(resumed).toMatchObject({ id: "live", title: "Upper A", restEndsAt: null });
    expect(resumed?.exercises[0].setLogs).toMatchObject([{ amount: 8, loadKg: 60, rir: 2 }]);
  });
});
