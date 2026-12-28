// test-inputs: none
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import type { ExerciseMetadata } from "../domain/exercise-metadata";
import { measureFor, measured } from "../domain/set-prescription";
import { SET_TYPES } from "../domain/set-log";
import type { LoadType } from "../domain/exercise-enrichment";
import { createAppDataApi, type BundledExercise, type Exercise } from "./api";
import * as schema from "./schema";
import { migrateToLatest, openTestDatabase, seedAtOldVersion } from "./testing";
import { kg, type Kg, km } from "../domain/units";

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
/** An Exercise's editable metadata, as the edit screen sends it back. */
const metadataOf = (e: Exercise): ExerciseMetadata => ({
  name: e.name,
  movementPattern: e.movementPattern,
  primaryMuscles: e.primaryMuscles,
  secondaryMuscles: e.secondaryMuscles,
  equipment: e.equipment,
  requiredEquipment: e.requiredEquipment,
  loadType: e.loadType,
  unilateral: e.unilateral,
  notes: e.notes,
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
    api.recordSetLog(bench.id, { setType: "warm-up", measure: "reps", amount: 10, loadKg: kg(40), rir: null });
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 2 });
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
  const rest = { startedAt: 33_456, endsAt: 123_456, reason: "below-range" as const };

  it("stores the rest, which a reopened database still has", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sessions-"));
    tempDirs.push(dir);
    const file = path.join(dir, "trainingtracker.db");
    const db = openTestDatabase({ file });
    const api = createAppDataApi(db, library);
    const { upper } = seed(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    expect(session.rest).toBeNull();
    api.setRest(session.id, rest);
    expect(api.getSession(session.id)?.rest).toEqual(rest);
    db.$client.close();

    const reopened = createAppDataApi(openTestDatabase({ file }), library);
    expect(reopened.getUnfinishedSession()?.rest).toEqual(rest);
    reopened.setRest(session.id, null);
    expect(reopened.getSession(session.id)?.rest).toBeNull();
  });

  it("only exists while the Session is unfinished, and finishing clears it", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.setRest(session.id, rest);
    api.finishSession(session.id);
    expect(api.getSession(session.id)?.rest).toBeNull();
    expect(() => api.setRest(session.id, rest)).toThrow(RangeError);
    expect(() => api.setRest("nope", rest)).toThrow(RangeError);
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

  it("expects the length its Workout Template says, and one chosen for this Session alone after that", () => {
    const { api, upper } = setup();
    api.setWorkoutTemplateMinutes(upper.id, 50);
    const { id, expectedMinutes } = api.startSession({ workoutTemplateId: upper.id });
    expect(expectedMinutes).toBe(50);
    api.setSessionMinutes(id, 30);
    expect(api.getSession(id)!.expectedMinutes).toBe(30);
    expect(api.getWorkoutTemplate(upper.id)!.expectedMinutes).toBe(50);
    expect(api.duplicateWorkoutTemplate(upper.id).expectedMinutes).toBe(50);
    expect(() => api.setSessionMinutes(id, 0)).toThrow(RangeError);
    expect(() => api.setWorkoutTemplateMinutes(upper.id, 2.5)).toThrow(RangeError);
    api.finishSession(id);
    expect(() => api.setSessionMinutes(id, 30)).toThrow("finished");
    expect(api.startSession().expectedMinutes).toBeNull();
  });

  it("freestyle starts empty and takes Exercises from the library as you go, measured by Load Type", () => {
    const { api } = setup();
    const session = api.startSession();
    expect(session).toMatchObject({ workoutTemplateId: null, title: "Freestyle", exercises: [] });
    api.addSessionExercise(session.id, "Plank");
    const rowing = api.addSessionExercise(session.id, "Rowing");
    expect(rowing).toMatchObject({ exerciseName: "Rowing", measure: "km", prescription: null, supersetId: null });
    api.recordSetLog(rowing.id, { setType: "working", measure: "km", amount: km(2.5), loadKg: null, rir: null });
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
    expect(() => api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 6 })).toThrow(/RIR/);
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
            expect(() => api.recordSetLog(sessionExercise.id, { setType, measure: "reps", amount: 8, loadKg: null, rir: null })).toThrow(
              /load is required/,
            );
          }
          expect(
            api.recordSetLog(sessionExercise.id, { setType: "warm-up", measure: "reps", amount: 8, loadKg: kg(0), rir: null }).loadKg,
          ).toBe(0);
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
    // By its Load Type each counts reps, seconds or km.
    for (const [id, amount] of Object.entries(amounts)) {
      const added = api.addSessionExercise(session.id, id);
      api.recordSetLog(added.id, { setType: "working", ...measured(added.measure, { amount }), loadKg: null, rir: null });
    }
    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs[0].loadKg)).toEqual([null, null, null, null]);
  });

  it("is closed once the Session is finished", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    expect(() =>
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null }),
    ).toThrow(/finished/);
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
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(62.5), rir: 1 });
    api.finishSession(session.id);
    const finished = api.getSession(session.id);

    const [bench, row] = api.listExerciseSlots(upper.id);
    api.updateSetPrescription(bench.id, { sets: 5, measure: "reps", min: 3, max: 5, rir: 2, restSeconds: 240, loadKg: kg(100) });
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
    const { upper, lower } = seedAtOldVersion(db, () => seed(before));
    db.run(sql`INSERT INTO sessions (id, workout_template_id, started_at) VALUES ('old1', ${upper.id}, 1000), ('old2', ${upper.id}, 2000)`);
    migrateToLatest(db);
    const api = createAppDataApi(db, library);
    expect(api.getSession("old2")).toMatchObject({ title: "", startedAt: 2000, endedAt: 2000, exercises: [] });
    expect(api.getUnfinishedSession()).toBeNull();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    expect(api.startSession({ workoutTemplateId: lower.id }).title).toBe("Lower A");
  });
});

describe("previous performance and Progression Suggestions", () => {
  /** Performs Bench Press with `sets` in a new Session on `day`, then finishes it unless `finish` is false. */
  const perform = (
    api: ReturnType<typeof createAppDataApi>,
    templateId: string,
    day: number,
    sets: { setType?: (typeof SET_TYPES)[number]; amount: number; loadKg: number; rir?: number | null }[],
    finish = true,
  ) => {
    vi.setSystemTime(new Date(2026, 0, day));
    const session = api.startSession({ workoutTemplateId: templateId });
    const bench = session.exercises[0];
    for (const { setType = "working", amount, loadKg, rir = null } of sets)
      api.recordSetLog(bench.id, { setType, measure: "reps", amount, loadKg: kg(loadKg), rir });
    if (finish) api.finishSession(session.id);
    return session;
  };
  const startAt = (api: ReturnType<typeof createAppDataApi>, templateId: string, day: number) => {
    vi.setSystemTime(new Date(2026, 0, day));
    return api.startSession({ workoutTemplateId: templateId }).exercises[0];
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("has none the first time an Exercise is performed", () => {
    const { api, upper } = setup();
    const bench = startAt(api, upper.id, 1);
    expect(api.getPreviousPerformance(bench.id)).toBeNull();
    expect(api.getProgressionSuggestion(bench.id)).toBeNull();
  });

  it("is the most recent finished Session's Hard Sets for that Exercise, without its warm-ups", () => {
    const { api, upper } = setup();
    perform(api, upper.id, 1, [{ amount: 8, loadKg: 50 }]);
    const latest = perform(api, upper.id, 3, [
      { setType: "warm-up", amount: 10, loadKg: 30 },
      { amount: 8, loadKg: 60, rir: 2 },
      { setType: "failure", amount: 6, loadKg: 60, rir: 0 },
    ]);
    const bench = startAt(api, upper.id, 5);
    const previous = api.getPreviousPerformance(bench.id);
    expect(previous?.sessionId).toBe(latest.id);
    expect(previous?.sets).toMatchObject([
      { setType: "working", amount: 8, loadKg: 60, rir: 2 },
      { setType: "failure", amount: 6, loadKg: 60, rir: 0 },
    ]);
  });

  it("skips an unfinished Session, a Session without the Exercise, and one with only warm-ups", () => {
    const { api, upper, lower } = setup();
    const counted = perform(api, upper.id, 1, [{ amount: 8, loadKg: 60 }]);
    perform(api, lower.id, 2, []);
    perform(api, upper.id, 3, [{ setType: "warm-up", amount: 10, loadKg: 30 }]);
    expect(api.getPreviousPerformance(startAt(api, upper.id, 4).id)?.sessionId).toBe(counted.id);
  });

  it("derives the suggestion from the active Gym Profile and the last Session, afresh on every call", () => {
    const { api, upper } = setup();
    const commercial = api.getActiveGymProfile()!;
    const home = api.createGymProfile(presetSettings("home-dumbbells"));
    perform(api, upper.id, 1, [
      { amount: 15, loadKg: 60 },
      { amount: 15, loadKg: 60 },
    ]);
    const bench = startAt(api, upper.id, 3);
    // Hypertrophy range 6-15: every Hard Set hit 15, so the next barbell load at the bottom of the range.
    expect(api.getProgressionSuggestion(bench.id)).toEqual({ amount: 6, loadKg: 62.5 });
    expect(api.getProgressionSuggestion(bench.id)).toEqual({ amount: 6, loadKg: 62.5 });
    // Nothing is stored: the suggestion follows the profile that is active now, and back again.
    api.setActiveGymProfile(home.id);
    expect(api.getProgressionSuggestion(bench.id)).toEqual({ amount: 16, loadKg: 60 });
    api.setActiveGymProfile(commercial.id);
    expect(api.getProgressionSuggestion(bench.id)).toEqual({ amount: 6, loadKg: 62.5 });
    // Nor does asking leave anything behind in the Session: it still has no sets.
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toEqual([]);
  });

  it("reads the loads in the user's weight unit: 22.46 kg reads 49.5 lb, short of 22.5 kg, and 22.5 kg, which is no increase", () => {
    for (const [unit, loadKg] of [
      ["lb", 22.5],
      ["kg", 25],
    ] as const) {
      const { api, upper } = setup();
      api.setWeightUnit(unit);
      perform(api, upper.id, 1, [{ amount: 15, loadKg: 22.46 }]);
      expect(api.getProgressionSuggestion(startAt(api, upper.id, 3).id)).toEqual({ amount: 6, loadKg });
    }
  });

  it("changes when a past Session is edited", () => {
    const { api, upper, db } = setup();
    perform(api, upper.id, 1, [{ amount: 10, loadKg: 60 }]);
    const bench = startAt(api, upper.id, 3);
    expect(api.getProgressionSuggestion(bench.id)).toEqual({ amount: 11, loadKg: 60 });
    db.update(schema.setLogs).set({ amount: 15 }).run();
    expect(api.getProgressionSuggestion(bench.id)).toEqual({ amount: 6, loadKg: 62.5 });
  });

  it("follows the Exercise's equipment and the active Gym Profile's increments", () => {
    const { api, upper } = setup();
    const home = api.createGymProfile(presetSettings("home-dumbbells"));
    perform(api, upper.id, 1, [{ amount: 15, loadKg: 60 }]);
    api.setActiveGymProfile(home.id);
    // Bench Press is a barbell Exercise and the home profile has no barbell: no heavier load, so one more rep.
    expect(api.getProgressionSuggestion(startAt(api, upper.id, 3).id)).toEqual({ amount: 16, loadKg: 60 });
  });

  it("is none for an Exercise added freestyle's first time, and uses no top of range afterwards", () => {
    const { api } = setup();
    vi.setSystemTime(new Date(2026, 0, 1));
    const first = api.startSession();
    const added = api.addSessionExercise(first.id, "Bench_Press");
    expect(api.getProgressionSuggestion(added.id)).toBeNull();
    api.recordSetLog(added.id, { setType: "working", measure: "reps", amount: 15, loadKg: kg(60), rir: null });
    api.finishSession(first.id);
    vi.setSystemTime(new Date(2026, 0, 3));
    const second = api.startSession();
    expect(api.getProgressionSuggestion(api.addSessionExercise(second.id, "Bench_Press").id)).toEqual({ amount: 16, loadKg: 60 });
  });

  describe("after an Exercise's Load Type is corrected", () => {
    const LOAD_TYPES = ["external", "bodyweight", "assisted", "time", "distance"] as const;
    type Sample = { amount: number; loadKg: Kg | null };
    // What a set of each Load Type looks like, once as the history to reuse and once as the history that must not be reused.
    const compatible: Record<LoadType, Sample> = {
      external: { amount: 10, loadKg: kg(60) },
      bodyweight: { amount: 10, loadKg: null },
      assisted: { amount: 10, loadKg: kg(30) },
      time: { amount: 40, loadKg: null },
      distance: { amount: 5, loadKg: null },
    };
    const incompatible: Record<LoadType, Sample> = {
      external: { amount: 20, loadKg: kg(99) },
      bodyweight: { amount: 21, loadKg: kg(7) },
      assisted: { amount: 22, loadKg: kg(55) },
      time: { amount: 90, loadKg: kg(8) },
      distance: { amount: 7, loadKg: null },
    };
    // Freestyle adds have no top of the range: one more rep or five more seconds at the same load, none for distance.
    const suggestionFor: Record<LoadType, { amount: number; loadKg: number | null } | null> = {
      external: { amount: 11, loadKg: 60 },
      bodyweight: { amount: 11, loadKg: null },
      assisted: { amount: 11, loadKg: 30 },
      time: { amount: 45, loadKg: null },
      distance: null,
    };
    const pairs = LOAD_TYPES.flatMap((from) => LOAD_TYPES.filter((to) => to !== from).map((to) => [from, to] as const));

    const custom = (
      api: ReturnType<typeof createAppDataApi>,
      loadType: LoadType,
      requiredEquipment: string[] = [],
      equipment: string | null = null,
    ) =>
      api.createCustomExercise({
        name: "Mover",
        movementPattern: "isolation",
        primaryMuscles: ["chest"],
        secondaryMuscles: [],
        equipment,
        requiredEquipment,
        loadType,
        unilateral: false,
        notes: "",
        photoUri: null,
      });
    const correct = (api: ReturnType<typeof createAppDataApi>, id: string, changes: Partial<ExerciseMetadata>) =>
      api.updateExercise(id, { ...metadataOf(api.getExercise(id)!), ...changes });
    /** A finished freestyle Session on `day` in which the Exercise, as it is now, is performed with `sets`. */
    const performFreestyle = (api: ReturnType<typeof createAppDataApi>, exerciseId: string, day: number, sets: Sample[]) => {
      vi.setSystemTime(new Date(2026, 0, day));
      const session = api.startSession();
      const added = api.addSessionExercise(session.id, exerciseId);
      for (const { amount, loadKg } of sets)
        api.recordSetLog(added.id, { setType: "working", ...measured(added.measure, { amount }), loadKg, rir: null });
      api.finishSession(session.id);
      return session;
    };
    const next = (api: ReturnType<typeof createAppDataApi>, exerciseId: string, day: number) => {
      vi.setSystemTime(new Date(2026, 0, day));
      return api.addSessionExercise(api.startSession().id, exerciseId);
    };

    it.each(pairs)("%s corrected to %s: the history is still shown as it was recorded, but suggests nothing", (from, to) => {
      const { api } = setup();
      const mover = custom(api, from);
      performFreestyle(api, mover.id, 1, [compatible[from]]);
      correct(api, mover.id, { loadType: to });
      const added = next(api, mover.id, 3);
      expect(added.loadType).toBe(to);
      expect(api.getPreviousPerformance(added.id)?.sets).toMatchObject([
        { ...compatible[from], measure: measureFor(from), loadType: from },
      ]);
      expect(api.getProgressionSuggestion(added.id)).toBeNull();
    });

    it.each(pairs)(
      "%s corrected to %s: the suggestion comes from the latest Session of the new Load Type, shown history from the latest of any",
      (from, to) => {
        const { api } = setup();
        const mover = custom(api, to);
        performFreestyle(api, mover.id, 1, [compatible[to]]);
        correct(api, mover.id, { loadType: from });
        performFreestyle(api, mover.id, 2, [incompatible[from]]);
        correct(api, mover.id, { loadType: to });
        const added = next(api, mover.id, 3);
        expect(api.getPreviousPerformance(added.id)?.sets).toMatchObject([{ ...incompatible[from], loadType: from }]);
        expect(api.getProgressionSuggestion(added.id)).toEqual(suggestionFor[to]);
      },
    );

    it("skips a newer Session of another Load Type for the suggestion however many there are, to the one before", () => {
      const { api } = setup();
      const mover = custom(api, "external");
      performFreestyle(api, mover.id, 1, [compatible.external]);
      correct(api, mover.id, { loadType: "assisted" });
      performFreestyle(api, mover.id, 2, [incompatible.assisted]);
      correct(api, mover.id, { loadType: "time" });
      performFreestyle(api, mover.id, 3, [incompatible.time]);
      correct(api, mover.id, { loadType: "external" });
      expect(api.getProgressionSuggestion(next(api, mover.id, 4).id)).toEqual({ amount: 11, loadKg: 60 });
    });

    it("keeps using a Session's own Load Type for its sets: a Session of the new Load Type counts from the day it was performed", () => {
      const { api } = setup();
      const mover = custom(api, "external");
      performFreestyle(api, mover.id, 1, [compatible.external]);
      correct(api, mover.id, { loadType: "assisted" });
      performFreestyle(api, mover.id, 2, [compatible.assisted]);
      const added = next(api, mover.id, 3);
      expect(api.getProgressionSuggestion(added.id)).toEqual({ amount: 11, loadKg: 30 });
      expect(api.getPreviousPerformance(added.id)?.sets).toMatchObject([{ loadKg: 30, loadType: "assisted" }]);
    });
  });

  describe("every row of the Exercise in the previous Session", () => {
    const sets = (
      api: ReturnType<typeof createAppDataApi>,
      sessionExerciseId: string,
      amounts: number[],
      setType: (typeof SET_TYPES)[number] = "working",
    ) => {
      for (const amount of amounts) api.recordSetLog(sessionExerciseId, { setType, measure: "reps", amount, loadKg: kg(60), rir: null });
    };
    const benchRows = (session: { exercises: { id: string; exerciseId: string }[] }) =>
      session.exercises.filter((e) => e.exerciseId === "Bench_Press");

    it("reads the Hard Sets of repeated and duplicated template slots' rows in slot order", () => {
      const { api, upper } = setup();
      const added = api.addExerciseSlot(upper.id, "Bench_Press");
      api.duplicateExerciseSlot(added.id);
      vi.setSystemTime(new Date(2026, 0, 1));
      const first = api.startSession({ workoutTemplateId: upper.id });
      const rows = benchRows(first);
      expect(rows).toHaveLength(3);
      sets(api, rows[0].id, [10, 9]);
      sets(api, rows[1].id, [8]);
      sets(api, rows[2].id, [7]);
      api.finishSession(first.id);
      vi.setSystemTime(new Date(2026, 0, 3));
      const target = benchRows(api.startSession({ workoutTemplateId: upper.id }))[0];
      expect(api.getPreviousPerformance(target.id)?.sets.map((s) => s.amount)).toEqual([10, 9, 8, 7]);
      // The fewest managed was 7, not 9: one more rep, not a load increase.
      expect(api.getProgressionSuggestion(target.id)).toEqual({ amount: 8, loadKg: 60 });
    });

    it("reads a freestyle Session's repeated adds, two and three of them", () => {
      const { api } = setup();
      for (const adds of [2, 3]) {
        vi.setSystemTime(new Date(2026, 0, 10 * adds));
        const session = api.startSession();
        const rows = Array.from({ length: adds }, () => api.addSessionExercise(session.id, "Bench_Press"));
        for (const [i, row] of rows.entries()) sets(api, row.id, [10 - i]);
        api.finishSession(session.id);
        vi.setSystemTime(new Date(2026, 0, 10 * adds + 2));
        const later = api.startSession();
        const target = api.addSessionExercise(later.id, "Bench_Press");
        expect(api.getPreviousPerformance(target.id)?.sets.map((s) => s.amount)).toEqual(rows.map((_, i) => 10 - i));
        expect(api.getProgressionSuggestion(target.id)).toEqual({ amount: 10 - (adds - 1) + 1, loadKg: 60 });
        api.discardSession(later.id);
      }
    });

    it("reads a template row and mid-Session adds of the same Exercise together, and skips a row of only warm-ups", () => {
      const { api, upper } = setup();
      vi.setSystemTime(new Date(2026, 0, 1));
      const first = api.startSession({ workoutTemplateId: upper.id });
      sets(api, benchRows(first)[0].id, [10], "warm-up");
      const added = api.addSessionExercise(first.id, "Bench_Press");
      const addedAgain = api.addSessionExercise(first.id, "Bench_Press");
      sets(api, added.id, [9]);
      sets(api, addedAgain.id, [7], "failure");
      api.finishSession(first.id);
      vi.setSystemTime(new Date(2026, 0, 3));
      const target = benchRows(api.startSession({ workoutTemplateId: upper.id }))[0];
      expect(api.getPreviousPerformance(target.id)?.sets.map((s) => [s.setType, s.amount])).toEqual([
        ["working", 9],
        ["failure", 7],
      ]);
      expect(api.getProgressionSuggestion(target.id)).toEqual({ amount: 8, loadKg: 60 });
    });

    it("picks the previous Session first, then reads all its rows: an older Session's rows are not mixed into a newer one's", () => {
      const { api } = setup();
      vi.setSystemTime(new Date(2026, 0, 1));
      const older = api.startSession();
      sets(api, api.addSessionExercise(older.id, "Bench_Press").id, [12]);
      sets(api, api.addSessionExercise(older.id, "Bench_Press").id, [3]);
      api.finishSession(older.id);
      vi.setSystemTime(new Date(2026, 0, 2));
      const newer = api.startSession();
      sets(api, api.addSessionExercise(newer.id, "Bench_Press").id, [9]);
      api.finishSession(newer.id);
      vi.setSystemTime(new Date(2026, 0, 3));
      const target = api.addSessionExercise(api.startSession().id, "Bench_Press");
      expect(api.getPreviousPerformance(target.id)).toMatchObject({ sessionId: newer.id, sets: [{ amount: 9 }] });
    });

    it("gives the same sets in the same order however many times it is asked, whatever order the rows were added in", () => {
      const { api } = setup();
      vi.setSystemTime(new Date(2026, 0, 1));
      const session = api.startSession();
      for (const amounts of [[10], [9, 8], [7]]) sets(api, api.addSessionExercise(session.id, "Bench_Press").id, amounts);
      api.finishSession(session.id);
      vi.setSystemTime(new Date(2026, 0, 3));
      const target = api.addSessionExercise(api.startSession().id, "Bench_Press");
      for (let i = 0; i < 5; i++) expect(api.getPreviousPerformance(target.id)?.sets.map((s) => s.amount)).toEqual([10, 9, 8, 7]);
    });

    it("counts only the rows of the Load Type being progressed when the Session held rows of two", () => {
      const { api } = setup();
      const mover = api.createCustomExercise({
        name: "Mover",
        movementPattern: "isolation",
        primaryMuscles: ["chest"],
        secondaryMuscles: [],
        equipment: null,
        requiredEquipment: [],
        loadType: "external",
        unilateral: false,
        notes: "",
        photoUri: null,
      });
      vi.setSystemTime(new Date(2026, 0, 1));
      const session = api.startSession();
      const asExternal = api.addSessionExercise(session.id, mover.id);
      sets(api, asExternal.id, [10]);
      api.updateExercise(mover.id, { ...metadataOf(api.getExercise(mover.id)!), loadType: "assisted" });
      const asAssisted = api.addSessionExercise(session.id, mover.id);
      api.recordSetLog(asAssisted.id, { setType: "working", measure: "reps", amount: 4, loadKg: kg(20), rir: null });
      api.finishSession(session.id);
      vi.setSystemTime(new Date(2026, 0, 3));
      const target = api.addSessionExercise(api.startSession().id, mover.id);
      expect(api.getPreviousPerformance(target.id)?.sets).toMatchObject([
        { amount: 10, loadKg: 60, loadType: "external" },
        { amount: 4, loadKg: 20, loadType: "assisted" },
      ]);
      expect(api.getProgressionSuggestion(target.id)).toEqual({ amount: 5, loadKg: 20 });
    });
  });

  describe("the load source follows the Exercise's effective requirement", () => {
    const customRequiring = (api: ReturnType<typeof createAppDataApi>, equipment: string | null, requiredEquipment: string[]) =>
      api.createCustomExercise({
        name: "Mover",
        movementPattern: "isolation",
        primaryMuscles: ["chest"],
        secondaryMuscles: [],
        equipment,
        requiredEquipment,
        loadType: "external",
        unilateral: false,
        notes: "",
        photoUri: null,
      });
    /** Hypertrophy range 6-15: the Exercise's slot is performed at 31 kg for 15 reps, twice, then the next Session's suggestion read. */
    let day = 1;
    const suggestionAfterTopHit = (api: ReturnType<typeof createAppDataApi>, templateId: string, exerciseId: string) => {
      vi.setSystemTime(new Date(2026, 0, day++));
      const session = api.startSession({ workoutTemplateId: templateId });
      const row = session.exercises.find((e) => e.exerciseId === exerciseId)!;
      for (let i = 0; i < 2; i++) api.recordSetLog(row.id, { setType: "working", measure: "reps", amount: 15, loadKg: kg(31), rir: null });
      api.finishSession(session.id);
      vi.setSystemTime(new Date(2026, 0, day++));
      const later = api.startSession({ workoutTemplateId: templateId });
      const suggestion = api.getProgressionSuggestion(later.exercises.find((e) => e.exerciseId === exerciseId)!.id);
      api.discardSession(later.id);
      return suggestion;
    };
    // The commercial profile: a 20 kg bar with plates, dumbbells to 50 kg in 2.5 kg steps, a 5 kg machine stack.
    const plates = { amount: 6, loadKg: 32.5 };
    const dumbbells = { amount: 6, loadKg: 32.5 };
    const stack = { amount: 6, loadKg: 35 };
    const keeps = { amount: 16, loadKg: 31 };

    it.each<[string | null, string[], { amount: number; loadKg: number }]>([
      // listed under, required
      ["barbell", ["e-z curl bar"], keeps],
      ["cable", ["barbell"], plates],
      ["other", ["barbell", "other"], plates],
      ["e-z curl bar", ["barbell", "e-z curl bar", "other"], plates],
      ["dumbbell", ["machine"], stack],
      ["machine", ["dumbbell"], dumbbells],
      ["kettlebells", ["dumbbell"], dumbbells],
      ["barbell", ["cable"], keeps],
      ["dumbbell", ["kettlebells"], keeps],
      ["barbell", ["barbell", "dumbbell"], keeps],
      [null, ["barbell"], plates],
      ["barbell", [], keeps],
    ])("a Custom Exercise listed under %s that requires %j", (listed, required, expected) => {
      const { api, upper } = setup();
      const mover = customRequiring(api, listed, required);
      api.addExerciseSlot(upper.id, mover.id);
      expect(suggestionAfterTopHit(api, upper.id, mover.id)).toEqual(expected);
    });

    it("follows an edit to a bundled Exercise's requirement, and not one to what it is listed under", () => {
      const { api, upper } = setup();
      // Bench Press is listed under, and requires, the barbell.
      expect(suggestionAfterTopHit(api, upper.id, "Bench_Press")).toEqual(plates);
      const bench = api.getExercise("Bench_Press")!;
      api.updateExercise("Bench_Press", { ...metadataOf(bench), equipment: "cable" });
      expect(suggestionAfterTopHit(api, upper.id, "Bench_Press")).toEqual(plates);
      api.updateExercise("Bench_Press", { ...metadataOf(bench), requiredEquipment: ["cable"] });
      expect(suggestionAfterTopHit(api, upper.id, "Bench_Press")).toEqual(keeps);
      api.updateExercise("Bench_Press", { ...metadataOf(bench), requiredEquipment: ["machine"] });
      expect(suggestionAfterTopHit(api, upper.id, "Bench_Press")).toEqual(stack);
    });

    it("follows an edit to a Custom Exercise's requirement after it was performed", () => {
      const { api, upper } = setup();
      const mover = customRequiring(api, "cable", ["cable"]);
      api.addExerciseSlot(upper.id, mover.id);
      expect(suggestionAfterTopHit(api, upper.id, mover.id)).toEqual(keeps);
      api.updateExercise(mover.id, { ...metadataOf(api.getExercise(mover.id)!), requiredEquipment: ["dumbbell"] });
      vi.setSystemTime(new Date(2026, 0, day++));
      const later = api.startSession({ workoutTemplateId: upper.id });
      expect(api.getProgressionSuggestion(later.exercises.find((e) => e.exerciseId === mover.id)!.id)).toEqual(dumbbells);
    });
  });

  it("rejects an unknown Session Exercise", () => {
    const { api } = setup();
    expect(() => api.getPreviousPerformance("nope")).toThrow(/no Session Exercise/);
    expect(() => api.getProgressionSuggestion("nope")).toThrow(/no Session Exercise/);
  });
});

describe("migrating to the Rest Timer schema", () => {
  it("keeps an unfinished Session with its Set Logs, now without a running rest", () => {
    const db = openTestDatabase({ version: 7 });
    const { upper } = seedAtOldVersion(db, () => seed(createAppDataApi(db, library)));
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('live', ${upper.id}, 'Upper A', 1000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('se1', 'live', 0, 'Bench_Press', 'external')`,
    );
    db.run(
      sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, rir, recorded_at) VALUES ('sl1', 'se1', 0, 'working', 'reps', 8, 60, 2, 1500)`,
    );
    migrateToLatest(db);
    const resumed = createAppDataApi(db, library).getUnfinishedSession();
    expect(resumed).toMatchObject({ id: "live", title: "Upper A", rest: null });
    expect(resumed?.exercises[0].setLogs).toMatchObject([{ amount: 8, loadKg: 60, rir: 2 }]);
  });
});

describe("a Set Log's note", () => {
  const recorded = () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench] = session.exercises;
    const logs = () => api.getSession(session.id)!.exercises[0].setLogs;
    return { api, bench, logs };
  };
  const set = { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null } as const;

  it("is saved trimmed, and is null when none or only spaces were typed", () => {
    const { api, bench, logs } = recorded();
    api.recordSetLog(bench.id, { ...set, note: "  left shoulder tight  " });
    api.recordSetLog(bench.id, set);
    api.recordSetLog(bench.id, { ...set, note: "   " });
    expect(logs().map((l) => l.note)).toEqual(["left shoulder tight", null, null]);
  });

  it("stays when a Set Log is edited without one, and changes or goes when one is given", () => {
    const { api, bench, logs } = recorded();
    const log = api.recordSetLog(bench.id, { ...set, note: "slow" });
    api.updateSetLog(log.id, { ...set, amount: 9 });
    expect(logs()[0]).toMatchObject({ amount: 9, note: "slow" });
    api.updateSetLog(log.id, { ...set, note: "fast" });
    expect(logs()[0]?.note).toBe("fast");
    api.updateSetLog(log.id, { ...set, note: "" });
    expect(logs()[0]?.note).toBeNull();
  });

  it("is added to a database holding Set Logs without rewriting them", () => {
    // The last schema before notes.
    const db = openTestDatabase({ version: 13 });
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at, ended_at) VALUES ('s1', NULL, 'Freestyle', 1000, 2000)`);
    db.run(sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type)
      VALUES ('e1', 's1', 0, 'Bench_Press', 'external')`);
    db.run(sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, rir, recorded_at)
      VALUES ('l1', 'e1', 0, 'working', 'reps', 8, 60, 2, 1500)`);
    migrateToLatest(db);
    const api = createAppDataApi(db, library);
    expect(api.getSession("s1")?.exercises[0].setLogs).toMatchObject([
      { id: "l1", setType: "working", amount: 8, loadKg: 60, rir: 2, recordedAt: 1500, note: null },
    ]);
  });
});

describe("undoing the deletion of a Set Log", () => {
  const logged = () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench] = session.exercises;
    const record = (amount: number) =>
      api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount, loadKg: kg(60), rir: 1, note: `${amount}` });
    const logs = () => api.getSession(session.id)!.exercises[0].setLogs;
    return { api, session, record, logs };
  };

  it("restores the Set Log as it was, in its place", () => {
    const { api, record, logs } = logged();
    for (const amount of [8, 7, 6]) record(amount);
    const before = logs();
    const deleted = api.deleteSetLog(before[1].id);
    expect(logs().map((l) => l.amount)).toEqual([8, 6]);
    api.restoreSetLog(deleted);
    expect(logs()).toEqual(before);
  });

  it("puts the last one back before a set recorded since", () => {
    const { api, record, logs } = logged();
    record(8);
    const last = record(7);
    const deleted = api.deleteSetLog(last.id);
    record(5);
    api.restoreSetLog(deleted);
    expect(logs().map((l) => l.amount)).toEqual([8, 7, 5]);
  });

  it("works in a finished Session, and fails once its Session is gone", () => {
    const { api, session, record, logs } = logged();
    const log = record(8);
    api.finishSession(session.id);
    const deleted = api.deleteSetLog(log.id);
    api.restoreSetLog(deleted);
    expect(logs()).toHaveLength(1);
    const again = api.deleteSetLog(log.id);
    api.deleteSession(session.id);
    expect(() => api.restoreSetLog(again)).toThrow("no Session Exercise");
  });
});

describe("the place of a Set Log in its set table", () => {
  it("is the order the Set Logs read in, and changes nothing else of them", () => {
    const api = createAppDataApi(openTestDatabase(), library);
    const session = api.startSession();
    const bench = api.addSessionExercise(session.id, "Bench_Press");
    const record = (amount: number) =>
      api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount, loadKg: kg(60), rir: null });
    const [first, second] = [record(1), record(2)];
    expect([first.place, second.place]).toEqual([0, 1]);

    api.placeSetLogs([
      { id: first.id, place: 2 },
      { id: second.id, place: 0 },
    ]);

    expect(api.getSession(session.id)!.exercises[0].setLogs).toEqual([
      { ...second, place: 0 },
      { ...first, place: 2 },
    ]);
    // A set recorded next comes after the last place.
    expect(record(3).place).toBe(3);
  });
});
