// test-inputs: tests/fixtures
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { LoadType } from "./exercise-enrichment";
import { suggestExercises } from "./exercise-suggestions";
import { lyftaSession, lyftaTime, lyftaWorkbook, serialIn2024, type LyftaFixtureRow } from "./fixtures/synthetic-lyfta";
import { parseLyftaExport } from "./lyfta";
import { planLyftaImport, type ImportableExercise } from "./lyfta-import";

const fixture = parseLyftaExport(
  new Uint8Array(readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "synthetic-lyfta-export.xlsx"))),
);

const exercise = (name: string, loadType: LoadType = "external", extra: Partial<ImportableExercise> = {}): ImportableExercise => ({
  id: name,
  name,
  loadType,
  cardio: false,
  custom: false,
  ...extra,
});

/** Every name of the fixture but "Imaginary Sled Contraption". */
const library = [
  exercise("Pullups", "bodyweight"),
  exercise("Hammer Curls"),
  exercise("Side Lateral Raise"),
  exercise("Barbell Bench Press - Medium Grip"),
  exercise("Barbell Squat"),
  exercise("Plank", "time"),
  exercise("Walking, Treadmill", "distance", { cardio: true }),
];

const plan = (parsed = fixture, options: Partial<Parameters<typeof planLyftaImport>[0]> = {}) => {
  let n = 0;
  return planLyftaImport({
    parsed,
    exercises: library,
    mappings: new Map(),
    existing: [],
    newId: () => `superset-${++n}`,
    ...options,
  });
};
const planned = (title: string, result = plan()) => result.sessions.find((s) => s.title === title)!;

/** One Session of these sets, planned against `exercises`. */
const planSets = (sets: LyftaFixtureRow[], exercises = library) =>
  plan(parseLyftaExport(lyftaWorkbook(lyftaSession("Push", serialIn2024(5, 2, 9), 0, sets))), { exercises });

/** [loadType, measure, amount, loadKg] of every set of every planned Exercise. */
const setsOf = (result: ReturnType<typeof plan>) =>
  result.sessions.flatMap((s) =>
    s.exercises.flatMap((e) => e.setLogs.map((log) => [e.loadType, log.measure, log.amount, log.loadKg] as const)),
  );

describe("planLyftaImport", () => {
  it("imports the Sessions whose names are all known and counts the others as waiting for review", () => {
    const result = plan();
    expect(result.sessions.map((s) => s.title)).toEqual(["Legs and Cardio", "Upper Day"]);
    expect(result.summary).toMatchObject({ imported: 2, duplicates: 0, waitingForReview: 1 });
  });

  it("matches a name exactly, preferring a Custom Exercise that carries it", () => {
    const own = exercise("Barbell Squat", "external", { id: "my-squat", custom: true });
    expect(planSets([{ Exercise: "Barbell Squat", Weight: 50, Reps: 5 }], [...library, own]).sessions[0].exercises[0].exerciseId).toBe(
      "my-squat",
    );
    expect(planSets([{ Exercise: "barbell squat", Weight: 50, Reps: 5 }]).summary).toMatchObject({ imported: 0, waitingForReview: 1 });
  });

  it.each(["Hammer Curl", "Curls Hammer", "hammer curls"])(
    'holds "%s" for one confirmation, however sure the suggestion, then imports it by the Exercise Mapping',
    (name) => {
      const suggestible = library.map((e) => ({ ...e, equipment: null, excluded: false }));
      const [best] = suggestExercises([name], suggestible).get(name)!;
      expect(best).toMatchObject({ exercise: { name: "Hammer Curls" }, confidence: expect.closeTo(1, 0) });
      const rows = [{ Exercise: name, Weight: 10, Reps: 8 }];

      const first = planSets(rows);
      expect(first.summary).toMatchObject({ imported: 0, waitingForReview: 1 });
      expect(first.unmatched).toEqual([{ name, waitingSessions: 1 }]);

      const confirmed = plan({ sessions: first.waiting, skippedRows: 0 }, { mappings: new Map([[name, "Hammer Curls"]]) });
      expect(confirmed.summary).toMatchObject({ imported: 1, waitingForReview: 0 });
      expect(confirmed.unmatched).toEqual([]);
    },
  );

  it("lists each unknown name once, the one most Sessions wait for first, and keeps those Sessions", () => {
    const day = (date: number, ...names: string[]) =>
      lyftaSession(
        `Day ${date}`,
        serialIn2024(5, date, 9),
        0,
        names.map((Exercise) => ({ Exercise, Weight: 10, Reps: 8 })),
      );
    const rows = [...day(3, "Sled", "Zed", "Sled"), ...day(2, "Zed", "Pullups"), ...day(1, "Abc"), ...day(4, "Pullups")];
    const result = plan(parseLyftaExport(lyftaWorkbook(rows)));

    expect(result.unmatched).toEqual([
      { name: "Zed", waitingSessions: 2 },
      { name: "Abc", waitingSessions: 1 },
      { name: "Sled", waitingSessions: 1 },
    ]);
    expect(result.waiting.map((s) => s.title)).toEqual(["Day 1", "Day 2", "Day 3"]);
    expect(result.summary).toMatchObject({ imported: 1, waitingForReview: 3 });
  });

  it("uses a remembered Exercise Mapping, ahead of an exact name", () => {
    const mappings = new Map([
      ["Imaginary Sled Contraption", "Barbell Squat"],
      ["Pullups", "Hammer Curls"],
    ]);
    const result = plan(fixture, { mappings });
    expect(result.summary).toMatchObject({ imported: 3, waitingForReview: 0 });
    // Both its names now mean the squat, on consecutive rows.
    expect(planned("Odd Machines", result).exercises.map((e) => [e.exerciseId, e.setLogs.map((log) => log.loadKg)])).toEqual([
      ["Barbell Squat", [60, 25]],
    ]);
    expect(planned("Upper Day", result).exercises[0].exerciseId).toBe("Hammer Curls");
  });

  it("ignores a mapping to an Exercise that no longer exists", () => {
    const result = plan(fixture, { mappings: new Map([["Imaginary Sled Contraption", "gone"]]) });
    expect(result.summary).toMatchObject({ imported: 2, waitingForReview: 1 });
  });

  it("skips a Session already recorded with the same start time and title", () => {
    const { startedAt } = planned("Upper Day");
    const result = plan(fixture, {
      existing: [
        { title: "Upper Day", startedAt, sourceStartedAt: null },
        { title: "Another title", startedAt: planned("Legs and Cardio").startedAt, sourceStartedAt: null },
      ],
    });
    expect(result.sessions.map((s) => s.title)).toEqual(["Legs and Cardio"]);
    expect(result.summary).toMatchObject({ imported: 1, duplicates: 1, waitingForReview: 1 });
  });

  it("keeps sets in row order, grouping consecutive rows of an Exercise", () => {
    const result = planSets([
      { Exercise: "Barbell Squat", Weight: 50, Reps: 5 },
      { Exercise: "Barbell Squat", Weight: 55, Reps: 5 },
      { Exercise: "Hammer Curls", Weight: 10, Reps: 10 },
      { Exercise: "Barbell Squat", Weight: 40, Reps: 8 },
    ]);
    expect(result.sessions[0].exercises.map((e) => [e.exerciseId, e.supersetId, e.setLogs.map((log) => log.loadKg)])).toEqual([
      ["Barbell Squat", null, [50, 55]],
      ["Hammer Curls", null, [10]],
      ["Barbell Squat", null, [40]],
    ]);
  });

  it("starts the Exercise again when a Cardio Log or a Superset's row came between its sets", () => {
    const squat = (loadKg: number, superset?: number): LyftaFixtureRow => ({
      Exercise: "Barbell Squat",
      Weight: loadKg,
      Reps: 5,
      ...(superset !== undefined && { "Superset id": superset }),
    });
    const grouped = (sets: LyftaFixtureRow[]) =>
      planSets(sets).sessions[0].exercises.map((e) => [e.exerciseId, e.setLogs.map((log) => log.loadKg)]);
    const curl = { Exercise: "Hammer Curls", "Superset id": 1, Weight: 10, Reps: 10 };

    expect(grouped([squat(50), { Exercise: "Walking, Treadmill", Time: lyftaTime(5, 0) }, squat(60)])).toEqual([
      ["Barbell Squat", [50]],
      ["Barbell Squat", [60]],
    ]);
    expect(grouped([curl, squat(50), curl, squat(60)])).toEqual([
      ["Hammer Curls", [10, 10]],
      ["Barbell Squat", [50]],
      ["Barbell Squat", [60]],
    ]);
    // A row that records nothing comes between nothing.
    expect(grouped([squat(50), { Exercise: "Walking, Treadmill", Distance: 1 }, squat(60)])).toEqual([["Barbell Squat", [50, 60]]]);
  });

  it("groups the rows sharing a Superset id into adjacent Exercises of one Superset", () => {
    expect(planned("Upper Day").exercises.map((e) => [e.exerciseId, e.supersetId, e.setLogs.map((log) => log.amount)])).toEqual([
      ["Pullups", null, [8, 6]],
      ["Hammer Curls", "superset-1", [10, 9]],
      ["Side Lateral Raise", "superset-1", [15, 14]],
      ["Barbell Bench Press - Medium Grip", null, [8, 11]],
    ]);
  });

  it("gives a Superset of a single Exercise no Superset", () => {
    const result = planSets([
      { Exercise: "Barbell Squat", "Superset id": 4, Weight: 50, Reps: 5 },
      { Exercise: "Barbell Squat", "Superset id": 4, Weight: 50, Reps: 5 },
    ]);
    expect(result.sessions[0].exercises.map((e) => [e.supersetId, e.setLogs.length])).toEqual([[null, 2]]);
  });

  it("reads an empty weight by the Exercise's Load Type", () => {
    const upper = planned("Upper Day");
    expect(upper.exercises[0].setLogs.map((log) => log.loadKg)).toEqual([null, null]);
    const legs = planned("Legs and Cardio");
    // External weight needs a load, so it is 0 kg and said; a hold needs none.
    expect(legs.exercises.map((e) => [e.loadType, e.setLogs.map((log) => log.loadKg)])).toEqual([
      ["external", [82.5, 82.5, 0]],
      ["time", [null]],
    ]);
    expect(plan().summary.warnings).toContain("Barbell Squat: 1 set had no weight and was imported as 0 kg.");
    expect(setsOf(planSets([{ Exercise: "Assisted Dip", Reps: 8 }], [exercise("Assisted Dip", "assisted")]))).toEqual([
      ["assisted", "reps", 8, null],
    ]);
  });

  it("keeps a weight on a bodyweight Exercise as its added load", () => {
    expect(setsOf(planSets([{ Exercise: "Pullups", Weight: 10, Reps: 5 }]))).toEqual([["bodyweight", "reps", 5, 10]]);
  });

  it("counts what the Exercise's Load Type measures: reps, seconds or km", () => {
    const result = planSets(
      [
        { Exercise: "Plank", Reps: 3, Time: lyftaTime(1, 30) },
        { Exercise: "Sled Push", Distance: 0.05, Reps: 2 },
        { Exercise: "Barbell Squat", Weight: 50, Reps: 5, Time: lyftaTime(0, 30) },
      ],
      [...library, exercise("Sled Push", "distance")],
    );
    expect(setsOf(result)).toEqual([
      ["time", "seconds", 90, null],
      ["distance", "km", 0.05, null],
      ["external", "reps", 5, 50],
    ]);
    expect(result.summary.warnings).toEqual([]);
  });

  it("keeps a set logged in another measure than the Exercise's as it was logged, and says so", () => {
    const result = planSets([
      { Exercise: "Plank", Reps: 12 },
      { Exercise: "Plank", Weight: 8, Reps: 10 },
      { Exercise: "Plank", Time: lyftaTime(0, 40) },
      { Exercise: "Barbell Squat", Time: lyftaTime(0, 20) },
      { Exercise: "Hammer Curls", Distance: 0.1 },
    ]);
    expect(setsOf(result)).toEqual([
      ["bodyweight", "reps", 12, null],
      ["external", "reps", 10, 8],
      ["time", "seconds", 40, null],
      ["time", "seconds", 20, null],
      ["distance", "km", 0.1, null],
    ]);
    expect(result.summary.warnings).toEqual([
      "Plank: 2 sets were logged in reps, not seconds, and kept as logged.",
      "Barbell Squat: 1 set was logged in seconds, not reps, and kept as logged.",
      "Hammer Curls: 1 set was logged in km, not reps, and kept as logged.",
    ]);
  });

  it("turns a cardio Exercise's rows into Cardio Logs, as moderate since the export records no intensity", () => {
    const legs = planned("Legs and Cardio");
    expect(legs.cardioLogs).toMatchObject([
      { exerciseId: "Walking, Treadmill", durationSeconds: 300, distanceKm: 0.4, intensity: "moderate" },
    ]);
    expect(legs.exercises.map((e) => e.exerciseId)).not.toContain("Walking, Treadmill");
    expect(plan().summary.warnings).toContain("Lyfta records no intensity: 1 Cardio Log was imported as moderate.");
  });

  it("makes working sets of unknown Set Types and warns about them", () => {
    const bench = planned("Upper Day").exercises.at(-1)!;
    expect(bench.setLogs.map((log) => log.setType)).toEqual(["working", "working"]);
    expect(plan().summary.warnings).toContain('Unknown Set Type "DROP_SET": 1 set was imported as working.');
  });

  it("leaves out rows with nothing to record, and a Session left with none, and says so", () => {
    const result = planSets([
      { Exercise: "Barbell Squat", Weight: 50 },
      { Exercise: "Walking, Treadmill", Distance: 1 },
    ]);
    expect(result.sessions).toEqual([]);
    expect(result.summary).toEqual({
      imported: 0,
      duplicates: 0,
      waitingForReview: 0,
      warnings: [
        "Barbell Squat: 1 row had no reps, time or distance and was left out.",
        "Walking, Treadmill: 1 row had no time for a Cardio Log and was left out.",
        "1 Session had nothing to import.",
      ],
    });
  });

  it("says how many rows the parser left out", () => {
    const rows = lyftaSession("Push", serialIn2024(5, 2, 9), 0, [{ Exercise: "Pullups", Reps: 5 }, { Reps: 4 }, { Reps: 3 }]);
    expect(plan(parseLyftaExport(lyftaWorkbook(rows))).summary.warnings).toEqual([
      "2 rows had no date or Exercise name and were left out.",
    ]);
  });

  it("warns only about what it imports", () => {
    const everything = plan().sessions;
    expect(plan(fixture, { existing: everything }).summary).toEqual({ imported: 0, duplicates: 2, waitingForReview: 1, warnings: [] });
  });

  it("names a Session without a title Freestyle", () => {
    const parsed = parseLyftaExport(lyftaWorkbook(lyftaSession("", serialIn2024(5, 2, 9), 0, [{ Exercise: "Pullups", Reps: 5 }])));
    const first = plan(parsed);
    expect(first.sessions[0].title).toBe("Freestyle");
    expect(plan(parsed, { existing: first.sessions }).summary).toMatchObject({ imported: 0, duplicates: 1 });
  });
});
