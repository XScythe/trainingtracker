import { sql } from "drizzle-orm";
import { measured } from "../domain/set-prescription";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise } from "./api";
import { countReads, migrateToLatest, openTestDatabase } from "./testing";
import { kg, km } from "../domain/units";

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

/** A Program with Upper A (Bench Press) and Lower A (Plank). */
const setup = () => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, [exercise("Bench Press"), exercise("Plank", "time")]);
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(lower.id, "Plank");
  return { db, api, upper, lower };
};

type Api = ReturnType<typeof setup>["api"];
const DAY = 86_400_000;
let day = 0;
beforeEach(() => {
  day = 0;
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 0, 1));
});
afterEach(() => vi.useRealTimers());

/** A finished Session on its own day, after the ones before it, with one working set per entry of `sets` on its first Exercise. */
const perform = (api: Api, workoutTemplateId: string | null, sets: [loadKg: number, reps: number][] = [[60, 8]]) => {
  vi.setSystemTime(Date.UTC(2026, 0, 1) + day++ * DAY);
  const session = api.startSession({ workoutTemplateId });
  const [first] = workoutTemplateId === null ? [api.addSessionExercise(session.id, "Bench_Press")] : session.exercises;
  for (const [loadKg, amount] of sets) {
    api.recordSetLog(first.id, {
      setType: "working",
      ...measured(first.measure, { amount: first.measure === "reps" ? amount : 30 }),
      loadKg: first.loadType === "external" ? kg(loadKg) : null,
      rir: null,
    });
  }
  vi.advanceTimersByTime(45 * 60_000);
  api.finishSession(session.id);
  return api.getSession(session.id)!;
};

describe("Session history", () => {
  it("lists finished Sessions newest first, with their Set Logs, and leaves out the unfinished one", () => {
    const { api, upper, lower } = setup();
    const first = perform(api, upper.id);
    const second = perform(api, lower.id);
    const third = perform(api, null);
    api.startSession({ workoutTemplateId: upper.id });
    const listed = api.listSessions();
    expect(listed.map((s) => s.id)).toEqual([third.id, second.id, first.id]);
    expect(listed[2]).toMatchObject({
      title: "Upper A",
      exercises: [{ exerciseName: "Bench Press", setLogs: [{ amount: 8, loadKg: 60 }] }],
    });
    expect(listed[2].endedAt! - listed[2].startedAt).toBe(45 * 60_000);
  });

  it("shows a change made since it was last read: a corrected set, an Exercise renamed", () => {
    const { api, upper } = setup();
    const { id } = perform(api, upper.id);
    const shown = () => api.getSession(id)!.exercises.map((e) => [e.exerciseName, e.setLogs.map((l) => l.amount)]);
    expect(shown()).toEqual([["Bench Press", [8]]]);
    api.updateSetLog(api.getSession(id)!.exercises[0].setLogs[0].id, {
      setType: "working",
      measure: "reps",
      amount: 9,
      loadKg: kg(60),
      rir: null,
    });
    api.updateExercise("Bench_Press", { ...api.getExercise("Bench_Press")!, name: "Flat Bench" });
    expect(shown()).toEqual([["Flat Bench", [9]]]);
  });

  it("is empty before the first Session is finished", () => {
    expect(setup().api.listSessions()).toEqual([]);
  });

  it("finds the previous Session of the same Workout Template: the latest finished one before it", () => {
    const { api, upper, lower } = setup();
    const a = perform(api, upper.id);
    perform(api, lower.id);
    const b = perform(api, upper.id);
    perform(api, null);
    const c = perform(api, upper.id);
    expect(api.getPreviousSession(a.id)).toBeNull();
    expect(api.getPreviousSession(b.id)?.id).toBe(a.id);
    expect(api.getPreviousSession(c.id)?.id).toBe(b.id);
  });

  it("has no previous Session for a freestyle Session, and none for an unknown one", () => {
    const { api, upper } = setup();
    perform(api, upper.id);
    expect(api.getPreviousSession(perform(api, null).id)).toBeNull();
    expect(api.getPreviousSession("missing")).toBeNull();
  });

  it("is not fooled by an unfinished Session of the same Workout Template", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id);
    const running = api.startSession({ workoutTemplateId: upper.id });
    expect(api.getPreviousSession(running.id)?.id).toBe(done.id);
    api.finishSession(running.id);
    expect(api.getPreviousSession(done.id)).toBeNull();
  });
});

describe("editing past Sessions", () => {
  it("edits a Set Log of a finished Session in place, keeping its place among the others", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [60, 7],
    ]);
    const [one, two] = done.exercises[0].setLogs;
    const edited = api.updateSetLog(one.id, { setType: "failure", measure: "reps", amount: 9, loadKg: kg(62.5), rir: 0 });
    expect(edited).toMatchObject({
      id: one.id,
      setType: "failure",
      measure: "reps",
      amount: 9,
      loadKg: 62.5,
      rir: 0,
      recordedAt: one.recordedAt,
    });
    expect(api.getSession(done.id)!.exercises[0].setLogs).toEqual([edited, two]);
  });

  it("rejects an invalid edit and changes nothing", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id);
    const [log] = done.exercises[0].setLogs;
    expect(() => api.updateSetLog(log.id, { setType: "working", measure: "reps", amount: 8, loadKg: null, rir: null })).toThrow(
      /load is required/,
    );
    expect(() => api.updateSetLog(log.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 6 })).toThrow(/RIR/);
    expect(() => api.updateSetLog("missing", { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null })).toThrow(
      /no Set Log/,
    );
    expect(api.getSession(done.id)!.exercises[0].setLogs).toEqual([log]);
  });

  it("deletes one Set Log of a finished Session and keeps the rest", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    const [one, two] = done.exercises[0].setLogs;
    api.deleteSetLog(one.id);
    expect(api.getSession(done.id)!.exercises[0].setLogs).toEqual([two]);
    expect(() => api.deleteSetLog(one.id)).toThrow(/no Set Log/);
  });

  it("deletes a whole Session with its Exercises and Set Logs, and nothing of another Session", () => {
    const { api, upper } = setup();
    const keep = perform(api, upper.id);
    const gone = perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    api.deleteSession(gone.id);
    expect(api.getSession(gone.id)).toBeNull();
    // Through the public API alone: the other Session is whole, and the deleted one's Exercises and Set Logs are not found anywhere.
    expect(api.listSessions()).toEqual([keep]);
    expect(api.getSession(keep.id)).toEqual(keep);
    expect(api.listSessions().flatMap((s) => s.exercises.flatMap((e) => e.setLogs.map((l) => l.id)))).toEqual(
      keep.exercises.flatMap((e) => e.setLogs.map((l) => l.id)),
    );
    for (const log of gone.exercises[0].setLogs) expect(() => api.deleteSetLog(log.id)).toThrow(/no Set Log/);
    expect(() => api.deleteSession(gone.id)).toThrow(/no Session/);
  });

  it("leaves no Set Log of a deleted or discarded Session behind, on skipped and unfinished ones too", () => {
    const { api, upper } = setup();
    const record = (id: string) => api.recordSetLog(id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null }).id;
    for (const remove of ["deleteSession", "discardSession"] as const) {
      const session = api.startSession({ workoutTemplateId: upper.id });
      const skipped = record(session.exercises[0].id);
      api.skipSessionExercise(session.exercises[0].id);
      const added = record(api.addSessionExercise(session.id, "Bench_Press").id);
      api[remove](session.id);
      expect(api.getSession(session.id)).toBeNull();
      expect(api.getUnfinishedSession()).toBeNull();
      for (const id of [skipped, added]) expect(() => api.deleteSetLog(id)).toThrow(/no Set Log/);
    }
  });

  it("also deletes the unfinished Session, which frees the slot for a new one", () => {
    const { api, upper } = setup();
    const running = api.startSession({ workoutTemplateId: upper.id });
    api.deleteSession(running.id);
    expect(api.getUnfinishedSession()).toBeNull();
    expect(() => api.startSession()).not.toThrow();
  });

  it("moves Next Up back when its Session is deleted, and leaves it when only a Set Log is edited or deleted", () => {
    const { api, upper, lower } = setup();
    const push = perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    api.deleteSetLog(push.exercises[0].setLogs[0].id);
    api.updateSetLog(push.exercises[0].setLogs[1].id, { setType: "working", measure: "reps", amount: 5, loadKg: kg(70), rir: null });
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    api.deleteSession(push.id);
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
  });
});

/** What the next Session Report compares with. */
describe("the previous Session of the same Workout Template, after editing past Sessions", () => {
  const lastTime = (api: Api, id: string) => api.getPreviousSession(id)?.exercises[0].setLogs.map((l) => [l.loadKg, l.amount]);

  it("reflects an edited Set Log, in the previous Session and in the history list", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    expect(lastTime(api, next.id)).toEqual([
      [60, 8],
      [60, 8],
    ]);
    api.updateSetLog(done.exercises[0].setLogs[1].id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(62.5), rir: 1 });
    expect(lastTime(api, next.id)).toEqual([
      [60, 8],
      [62.5, 10],
    ]);
    expect(api.listSessions()[0].exercises[0].setLogs.map((l) => [l.loadKg, l.amount])).toEqual(lastTime(api, next.id));
  });

  it("reflects a deleted Set Log, and a previous Session left with none", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    api.deleteSetLog(done.exercises[0].setLogs[0].id);
    expect(lastTime(api, next.id)).toEqual([[65, 6]]);
    api.deleteSetLog(done.exercises[0].setLogs[1].id);
    expect(lastTime(api, next.id)).toEqual([]);
    expect(api.getPreviousSession(next.id)?.id).toBe(done.id);
  });

  it("reflects a deleted Session: the one before it becomes last time, and with none there is no last time", () => {
    const { api, upper } = setup();
    const oldest = perform(api, upper.id, [[55, 10]]);
    const recent = perform(api, upper.id, [[60, 8]]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    expect(api.getPreviousSession(next.id)?.id).toBe(recent.id);
    api.deleteSession(recent.id);
    expect(lastTime(api, next.id)).toEqual([[55, 10]]);
    api.deleteSession(oldest.id);
    expect(api.getPreviousSession(next.id)).toBeNull();
  });

  it("is not changed by editing a Session of another Workout Template or a freestyle one", () => {
    const { api, upper, lower } = setup();
    perform(api, upper.id, [[60, 8]]);
    const plank = perform(api, lower.id);
    const free = perform(api, null, [[30, 12]]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    api.updateSetLog(plank.exercises[0].setLogs[0].id, { setType: "working", measure: "seconds", amount: 99, loadKg: null, rir: null });
    api.updateSetLog(free.exercises[0].setLogs[0].id, { setType: "working", measure: "reps", amount: 1, loadKg: kg(1), rir: null });
    api.deleteSession(free.id);
    expect(lastTime(api, next.id)).toEqual([[60, 8]]);
  });
});

describe("the Progression Suggestion after editing past Sessions", () => {
  /** A started Upper A Session, and what is suggested for its Bench Press as history stands each time it is asked. */
  const nextBench = (api: Api, workoutTemplateId: string) => {
    const [bench] = api.startSession({ workoutTemplateId }).exercises;
    return () => api.getProgressionSuggestion(bench.id);
  };
  const edit = (loadKg: number, amount: number, setType: "working" | "warm-up" = "working") => ({
    setType,
    measure: "reps" as const,
    amount,
    loadKg: kg(loadKg),
    rir: null,
  });

  it("follows an edited Set Log: its reps, its load and its Set Type", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [60, 9],
    ]);
    const [one, two] = done.exercises[0].setLogs;
    const suggestion = nextBench(api, upper.id);
    expect(suggestion()).toEqual({ loadKg: 60, amount: 9 });
    api.updateSetLog(one.id, edit(60, 10));
    expect(suggestion()).toEqual({ loadKg: 60, amount: 10 });
    api.updateSetLog(two.id, edit(70, 9));
    expect(suggestion()).toEqual({ loadKg: 70, amount: 10 });
    api.updateSetLog(two.id, edit(70, 9, "warm-up"));
    expect(suggestion()).toEqual({ loadKg: 60, amount: 11 });
  });

  it("follows a deleted Set Log, back to the Session before once the last one has none left, and to nothing", () => {
    const { api, upper } = setup();
    const older = perform(api, upper.id, [[55, 10]]);
    const recent = perform(api, upper.id, [
      [60, 8],
      [65, 9],
    ]);
    const [light, heavy] = recent.exercises[0].setLogs;
    const suggestion = nextBench(api, upper.id);
    expect(suggestion()).toEqual({ loadKg: 65, amount: 10 });
    api.deleteSetLog(heavy.id);
    expect(suggestion()).toEqual({ loadKg: 60, amount: 9 });
    api.deleteSetLog(light.id);
    expect(suggestion()).toEqual({ loadKg: 55, amount: 11 });
    api.deleteSetLog(older.exercises[0].setLogs[0].id);
    expect(suggestion()).toBeNull();
  });

  it("follows a deleted Session: the one before it counts again, and with none there is no suggestion", () => {
    const { api, upper } = setup();
    const oldest = perform(api, upper.id, [[55, 10]]);
    const recent = perform(api, upper.id, [[60, 8]]);
    const suggestion = nextBench(api, upper.id);
    expect(suggestion()).toEqual({ loadKg: 60, amount: 9 });
    api.deleteSession(recent.id);
    expect(suggestion()).toEqual({ loadKg: 55, amount: 11 });
    api.deleteSession(oldest.id);
    expect(suggestion()).toBeNull();
  });

  it("follows edits and deletes of a freestyle Session too, which no Workout Template's comparison sees", () => {
    const { api, upper } = setup();
    perform(api, upper.id, [[60, 8]]);
    const free = perform(api, null, [[40, 9]]);
    const suggestion = nextBench(api, upper.id);
    expect(suggestion()).toEqual({ loadKg: 40, amount: 10 });
    api.updateSetLog(free.exercises[0].setLogs[0].id, edit(42.5, 8));
    expect(suggestion()).toEqual({ loadKg: 42.5, amount: 9 });
    api.deleteSession(free.id);
    expect(suggestion()).toEqual({ loadKg: 60, amount: 9 });
  });

  it("follows an edit of a Set Log on an Exercise that was then skipped", () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const log = api.recordSetLog(session.exercises[0].id, edit(60, 8));
    api.skipSessionExercise(session.exercises[0].id);
    api.finishSession(session.id);
    vi.advanceTimersByTime(DAY);
    const suggestion = nextBench(api, upper.id);
    api.updateSetLog(log.id, edit(50, 9));
    expect(suggestion()).toEqual({ loadKg: 50, amount: 10 });
  });
});

describe("a past Session's logs", () => {
  /** What the history detail reads: each Exercise with its Set Logs' measure and amount. */
  const logsOf = (api: Api, id: string) =>
    api.getSession(id)!.exercises.map((e) => [e.exerciseId, e.setLogs.map((l) => [l.measure, l.amount])]);

  it("are read for a Workout Template's Session, a freestyle one, and a skipped Exercise", () => {
    const { api, upper, lower } = setup();
    expect(logsOf(api, perform(api, upper.id).id)).toEqual([["Bench_Press", [["reps", 8]]]]);
    expect(logsOf(api, perform(api, lower.id).id)).toEqual([["Plank", [["seconds", 30]]]]);
    expect(logsOf(api, perform(api, null).id)).toEqual([["Bench_Press", [["reps", 8]]]]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 5, loadKg: kg(60), rir: null });
    api.skipSessionExercise(session.exercises[0].id);
    api.finishSession(session.id);
    expect(logsOf(api, session.id)).toEqual([["Bench_Press", [["reps", 5]]]]);
  });
});

const rowing: BundledExercise = { ...exercise("Rowing", "distance"), category: "cardio", movementPattern: "cardio" };

describe("a past Session's Cardio Logs", () => {
  /** `setup` with a cardio Exercise in the library too. */
  const withRowing = () => {
    const { db, upper } = setup();
    const library = [exercise("Bench Press"), exercise("Plank", "time"), rowing];
    return { api: createAppDataApi(db, library), upper };
  };
  const row = { exerciseId: "Rowing", durationSeconds: 1500, distanceKm: km(4.2), intensity: "moderate" } as const;
  const easy = { exerciseId: "Rowing", durationSeconds: 600, distanceKm: null, intensity: "easy" } as const;
  /** A finished Session with these Cardio Logs and nothing else added. */
  const performed = (api: Api, workoutTemplateId: string | null, entries: (typeof row | typeof easy)[]) => {
    vi.setSystemTime(Date.UTC(2026, 0, 1) + day++ * DAY);
    const session = api.startSession({ workoutTemplateId });
    for (const entry of entries) api.addCardioLog(session.id, entry);
    api.finishSession(session.id);
    return session.id;
  };

  it("are read for a Workout Template's Session and a freestyle one, in the order added, in the detail and the history", () => {
    const { api, upper } = withRowing();
    const templated = performed(api, upper.id, [row, easy]);
    const freestyle = performed(api, null, [easy]);
    expect(api.getSession(templated)!.cardioLogs).toMatchObject([
      { ...row, exerciseName: "Rowing" },
      { ...easy, exerciseName: "Rowing" },
    ]);
    expect(api.getSession(freestyle)!.cardioLogs).toMatchObject([easy]);
    expect(api.listSessions().map((s) => s.cardioLogs)).toEqual([
      api.getSession(freestyle)!.cardioLogs,
      api.getSession(templated)!.cardioLogs,
    ]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    expect(next.cardioLogs).toEqual([]);
    expect(api.getPreviousSession(next.id)!.cardioLogs).toEqual(api.getSession(templated)!.cardioLogs);
  });

  it("go with their deleted or discarded Session, and no other Session's do", () => {
    const { api, upper } = withRowing();
    const keep = performed(api, null, [row]);
    const gone = performed(api, upper.id, [easy]);
    api.deleteSession(gone);
    expect(api.getSession(gone)).toBeNull();
    for (const remove of ["deleteSession", "discardSession"] as const) {
      const running = api.startSession();
      api.addCardioLog(running.id, easy);
      api[remove](running.id);
      expect(api.getSession(running.id)).toBeNull();
    }
    expect(api.getSession(keep)!.cardioLogs).toMatchObject([row]);
  });

  it("are added only to an unfinished Session, for a cardio Exercise that is not Excluded, and only when valid", () => {
    const { api } = withRowing();
    const session = api.startSession();
    expect(() => api.addCardioLog(session.id, { ...easy, exerciseId: "Bench_Press" })).toThrow(/not a cardio Exercise/);
    expect(() => api.addCardioLog(session.id, { ...easy, exerciseId: "Nothing" })).toThrow(/no Exercise/);
    expect(() => api.addCardioLog(session.id, { ...easy, durationSeconds: 0 })).toThrow(/duration/);
    api.excludeExercise("Rowing");
    expect(() => api.addCardioLog(session.id, easy)).toThrow(/Excluded Exercise/);
    expect(api.getSession(session.id)!.cardioLogs).toEqual([]);
    api.finishSession(session.id);
    expect(() => api.addCardioLog(session.id, easy)).toThrow(/finished/);
  });

  it("start empty for a database from before them, which keeps its Sessions and Set Logs", () => {
    const db = openTestDatabase({ version: 8 });
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at, ended_at) VALUES ('s1', NULL, 'Freestyle', 1000, 5000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('e1', 's1', 0, 'Bench_Press', 'external')`,
    );
    db.run(sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, load_kg, rir, recorded_at)
      VALUES ('l1', 'e1', 0, 'working', 'reps', 8, 60, 1, 2000)`);
    migrateToLatest(db);

    const api = createAppDataApi(db, [exercise("Bench Press"), rowing]);
    expect(api.getSession("s1")).toMatchObject({ cardioLogs: [], exercises: [{ setLogs: [{ amount: 8, loadKg: 60, rir: 1 }] }] });
    const running = api.startSession();
    api.addCardioLog(running.id, easy);
    expect(api.getSession(running.id)!.cardioLogs).toMatchObject([easy]);
    api.deleteSession("s1");
    expect(api.listSessions()).toEqual([]);
  });
});

describe("a long history", () => {
  const TABLES = ["sessions", "session_exercises", "set_logs", "cardio_logs"];
  /** A read of an app with this many finished Sessions of each Workout Template, and how many queries it takes. */
  const queries = (sessions: number, read: (api: Api, latest: string) => unknown) => {
    const { api, db, upper, lower } = setup();
    let latest = "";
    for (let i = 0; i < sessions; i++) {
      perform(api, lower.id);
      latest = perform(api, upper.id).id;
    }
    return TABLES.map((table) => countReads(db, table, () => read(api, latest)).queries);
  };

  it("is listed in as many queries as a short one, so years of Sessions open as quickly", () => {
    const list = (api: Api) => api.listSessions();
    expect(queries(30, list)).toEqual(queries(2, list));
  });

  it("is read a part at a time, each part hydrated and no more than it", () => {
    const { api, db, upper } = setup();
    for (let i = 0; i < 7; i++) perform(api, upper.id);
    const all = api.listSessions();
    let parts: ReturnType<Api["listSessions"]> = [];
    const read = () => (parts = [0, 3, 6, 9].flatMap((skip) => api.listSessions({ limit: 3, skip })));
    expect(countReads(db, "sessions", read).rows).toBe(all.length);
    expect(parts).toEqual(all);
    expect(countReads(db, "set_logs", () => api.listSessions({ limit: 1 })).rows).toBe(all[0].exercises.flatMap((e) => e.setLogs).length);
  });

  it("is not read through to find the Session before one", () => {
    const { api, db, upper } = setup();
    const ids = Array.from({ length: 30 }, () => perform(api, upper.id).id);
    const find = () => expect(api.getPreviousSession(ids[29])?.id).toBe(ids[28]);
    expect(countReads(db, "sessions", find).rows).toBeLessThan(5);
  });
});
