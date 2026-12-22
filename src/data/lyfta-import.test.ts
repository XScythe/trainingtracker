// test-inputs: tests/fixtures
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isMainThread } from "node:worker_threads";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  lyftaDuration,
  lyftaSession,
  lyftaTime,
  lyftaWorkbook,
  serialIn2024,
  SYNTHETIC_LYFTA_ROWS,
  type LyftaFixtureRow,
} from "../domain/fixtures/synthetic-lyfta";
import { presetSettings } from "../domain/gym-profile";
import { parseLyftaExport } from "../domain/lyfta";
import { createAppDataApi, type AppDataApi } from "./api";
import { createTestAppDataApi, migrateToLatest, openTestDatabase } from "./testing";
import { kg } from "../domain/units";

const fixture = new Uint8Array(readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "synthetic-lyfta-export.xlsx")));

/** A later full export: the same history with one newer Session on top. */
const overlapping = lyftaWorkbook([
  ...lyftaSession("Upper Day", serialIn2024(3, 11, 7, 20), lyftaDuration(0, 48, 0), [{ Exercise: "Pullups", Reps: 9 }]),
  ...SYNTHETIC_LYFTA_ROWS,
]);

const workbookOf = (sets: LyftaFixtureRow[], day = 1) =>
  lyftaWorkbook(lyftaSession("Push", serialIn2024(5, day, 9), lyftaDuration(0, 30, 0), sets));

const localTime = (month: number, day: number, hour: number, minute: number) => new Date(2024, month - 1, day, hour, minute).getTime();

const idOf = (api: AppDataApi, name: string) => api.listExercises().find((e) => e.name === name)!.id;

/** Each recorded Session as its title and its Set Logs and Cardio Logs. */
const history = (api: AppDataApi) =>
  api.listSessions().map((s) => ({
    title: s.title,
    sets: s.exercises.flatMap((e) => e.setLogs.map((log) => `${e.exerciseName} ${log.amount} ${log.measure} ${log.loadKg}`)),
    cardio: s.cardioLogs.map((log) => `${log.exerciseName} ${log.durationSeconds} s ${log.distanceKm} km ${log.intensity}`),
  }));

describe("importing a Lyfta export", () => {
  it("records its fully matched Sessions in history, newest first, and reports the rest", () => {
    const api = createTestAppDataApi();

    const summary = api.importLyftaExport(fixture);

    expect(summary).toMatchObject({
      imported: 2,
      duplicates: 0,
      waitingForReview: 1,
      unmatched: [{ name: "Imaginary Sled Contraption", waitingSessions: 1 }],
      warnings: [
        "Barbell Squat: 1 set had no weight and was imported as 0 kg.",
        "Lyfta records no intensity: 1 Cardio Log was imported as moderate.",
        'Unknown Set Type "DROP_SET": 1 set was imported as working.',
      ],
    });
    expect(history(api)).toEqual([
      {
        title: "Upper Day",
        sets: [
          "Pullups 8 reps null",
          "Pullups 6 reps null",
          "Hammer Curls 10 reps 12",
          "Hammer Curls 9 reps 12",
          "Side Lateral Raise 15 reps 7",
          "Side Lateral Raise 14 reps 7",
          "Barbell Bench Press - Medium Grip 8 reps 47.5",
          "Barbell Bench Press - Medium Grip 11 reps 35",
        ],
        cardio: [],
      },
      {
        title: "Legs and Cardio",
        sets: ["Barbell Squat 5 reps 82.5", "Barbell Squat 4 reps 82.5", "Barbell Squat 7 reps 0", "Plank 45 seconds null"],
        cardio: ["Walking, Treadmill 300 s 0.4 km moderate"],
      },
    ]);
  });

  it("records each Session as finished, freestyle, with its Superset and no Set Prescription", () => {
    const api = createTestAppDataApi();
    api.importLyftaExport(fixture);

    const [upper] = api.listSessions();
    expect(upper).toMatchObject({
      workoutTemplateId: null,
      startedAt: localTime(3, 8, 7, 15),
      endedAt: localTime(3, 8, 7, 15) + (52 * 60 + 30) * 1000,
      restEndsAt: null,
    });
    expect(upper.exercises.every((e) => e.prescription === null && e.status === "active")).toBe(true);
    const [pullups, curls, raise, bench] = upper.exercises.map((e) => e.supersetId);
    expect(curls).not.toBeNull();
    expect(raise).toBe(curls);
    expect([pullups, bench]).toEqual([null, null]);
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("duplicates nothing when the export, or an overlapping one, is imported again", () => {
    const api = createTestAppDataApi();
    api.importLyftaExport(fixture);

    expect(api.importLyftaExport(fixture)).toMatchObject({ imported: 0, duplicates: 2, waitingForReview: 1, warnings: [] });
    expect(api.listSessions()).toHaveLength(2);

    expect(api.importLyftaExport(overlapping)).toMatchObject({ imported: 1, duplicates: 2, waitingForReview: 1 });
    expect(api.listSessions().map((s) => [s.title, s.startedAt])).toEqual([
      ["Upper Day", localTime(3, 11, 7, 20)],
      ["Upper Day", localTime(3, 8, 7, 15)],
      ["Legs and Cardio", localTime(3, 6, 18, 0)],
    ]);
  });

  it("imports a waiting Session once its name has a remembered Exercise Mapping", () => {
    const api = createTestAppDataApi();
    api.importLyftaExport(fixture);

    api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Hammer Curls"));
    // Remembering it again replaces what the name meant.
    api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Barbell Squat"));

    expect(api.importLyftaExport(fixture)).toMatchObject({ imported: 1, duplicates: 2, waitingForReview: 0 });
    expect(history(api).at(-1)).toMatchObject({
      title: "Odd Machines",
      sets: ["Barbell Squat 10 reps 60", "Barbell Squat 12 reps 25"],
    });
  });

  it("imports the waiting Sessions once their names are confirmed, and says what became of the whole export", () => {
    const api = createTestAppDataApi();
    const skipped = lyftaWorkbook([...SYNTHETIC_LYFTA_ROWS, { Reps: 4 }]);
    const first = api.importLyftaExport(skipped);

    // Nothing confirmed yet: nothing more to import.
    expect(api.resumeLyftaImport(first)).toEqual(first);

    api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Barbell Squat"));
    const resumed = api.resumeLyftaImport(first);

    expect(resumed).toMatchObject({ imported: 3, duplicates: 0, waitingForReview: 0, unmatched: [], waiting: [] });
    // What the export left out is said once.
    expect(resumed.warnings).toEqual(first.warnings);
    expect(api.listSessions().map((s) => s.title)).toEqual(["Upper Day", "Legs and Cardio", "Odd Machines"]);
  });

  it("keeps Exercise Mappings, lists them by name, and applies them to the next import", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "mappings-")), "app.db");
    const before = createAppDataApi(openTestDatabase({ file }));
    before.rememberExerciseMapping("lyfta", "Sled Thing", idOf(before, "Hammer Curls"));
    before.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(before, "Barbell Squat"));

    // The app is closed and opened again.
    const api = createAppDataApi(openTestDatabase({ file }));

    expect(api.listExerciseMappings()).toEqual([
      { source: "lyfta", name: "Imaginary Sled Contraption", exerciseId: idOf(api, "Barbell Squat"), exerciseName: "Barbell Squat" },
      { source: "lyfta", name: "Sled Thing", exerciseId: idOf(api, "Hammer Curls"), exerciseName: "Hammer Curls" },
    ]);
    expect(api.importLyftaExport(fixture)).toMatchObject({ imported: 3, waitingForReview: 0, unmatched: [] });

    api.rememberExerciseMapping("lyfta", "Sled Thing", idOf(api, "Barbell Squat"));
    expect(api.listExerciseMappings()[1]).toMatchObject({ name: "Sled Thing", exerciseName: "Barbell Squat" });
    rmSync(path.dirname(file), { recursive: true, force: true });
  });

  it("suggests Exercises for a name, never an Excluded Exercise", () => {
    const api = createTestAppDataApi();
    const suggested = () => api.suggestExercisesFor(["Hammer Curl"]).get("Hammer Curl")!;
    expect(suggested()[0]).toMatchObject({ exercise: { name: "Hammer Curls" }, confidence: 0.99 });

    api.excludeExercise(idOf(api, "Hammer Curls"));
    expect(suggested().map((s) => s.exercise.name)).not.toContain("Hammer Curls");
  });

  it("refuses to remember a mapping to an Exercise that does not exist", () => {
    const api = createTestAppDataApi();
    expect(() => api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", "nothing")).toThrow(RangeError);
  });

  it("matches a Custom Exercise by its name, and imports an Excluded Exercise's history", () => {
    const api = createTestAppDataApi();
    api.createCustomExercise({
      name: "Imaginary Sled Contraption",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: "machine",
      requiredEquipment: ["machine"],
      loadType: "external",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
    api.excludeExercise(idOf(api, "Barbell Squat"));

    expect(api.importLyftaExport(fixture)).toMatchObject({ imported: 3, waitingForReview: 0 });
  });

  it("records a unilateral Exercise's sets without a side, and they stay editable", () => {
    const api = createTestAppDataApi();
    api.importLyftaExport(workbookOf([{ Exercise: "One-Arm Dumbbell Row", Weight: 24, Reps: 8 }]));

    const [row] = api.listSessions()[0].exercises;
    expect(row).toMatchObject({ unilateral: false, setLogs: [{ side: null }] });
    expect(api.updateSetLog(row.setLogs[0].id, { setType: "working", measure: "reps", amount: 9, loadKg: kg(24), rir: 2 })).toMatchObject({
      amount: 9,
    });
  });

  it("gives the next Session its previous performance, leaving sets logged in another measure out of the suggestion", () => {
    const api = createTestAppDataApi();
    api.createGymProfile(presetSettings("commercial"));
    api.importLyftaExport(workbookOf([{ Exercise: "Plank", Time: 1 / 24 / 60 + 1 / 24 }], 1));
    // Later logged in reps, which the plank does not count.
    api.importLyftaExport(workbookOf([{ Exercise: "Plank", Reps: 12 }], 2));

    const session = api.startSession();
    const plank = api.addSessionExercise(session.id, idOf(api, "Plank"));

    // Shown as logged: the newest performance is the one in reps.
    expect(api.getPreviousPerformance(plank.id)?.sets).toMatchObject([{ loadType: "bodyweight", measure: "reps", amount: 12 }]);
    // The suggestion is in seconds, from the hold of 1:01 before it.
    expect(api.getProgressionSuggestion(plank.id)).toEqual({ amount: 66, loadKg: null });
  });

  it("records nothing from a file that is not a Lyfta export", () => {
    const api = createTestAppDataApi();
    expect(() => api.importLyftaExport(new TextEncoder().encode("not a workbook"))).toThrow("This is not an xlsx file.");
    expect(api.listSessions()).toEqual([]);
  });

  it("works on a database migrated with history already in it", () => {
    // Main's last migration: the history is the one a user already has when this change lands.
    const db = openTestDatabase({ version: 11 });
    const startedAt = localTime(3, 6, 18, 0);
    db.run(
      sql`INSERT INTO sessions (id, title, started_at, ended_at) VALUES ('old', 'Legs and Cardio', ${startedAt}, ${startedAt + 1000})`,
    );
    db.run(sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type) VALUES ('e', 'old', 0, 'x', 'external')`);
    db.run(
      sql`INSERT INTO set_logs (id, session_exercise_id, position, set_type, measure, amount, recorded_at) VALUES ('s', 'e', 0, 'working', 'reps', 5, ${startedAt})`,
    );
    db.run(
      sql`INSERT INTO cardio_logs (id, session_id, position, exercise_id, duration_seconds, intensity, recorded_at) VALUES ('c', 'old', 0, 'x', 60, 'easy', ${startedAt})`,
    );

    migrateToLatest(db);
    const api = createAppDataApi(db);
    api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Barbell Squat"));

    expect(api.importLyftaExport(fixture)).toMatchObject({ imported: 2, duplicates: 1, waitingForReview: 0 });
    const old = api.getSession("old")!;
    expect(old).toMatchObject({ title: "Legs and Cardio", startedAt });
    // Logs from before rows were kept have no place in an export.
    expect(old.exercises[0].setLogs[0]).not.toHaveProperty("source");
    expect(old.cardioLogs[0]).not.toHaveProperty("source");
  });
});

/** Runs `run` with the device in another time zone. */
function inZone<T>(zone: string, run: () => T): T {
  vi.stubEnv("TZ", zone);
  try {
    return run();
  } finally {
    vi.unstubAllEnvs();
  }
}

/** Gives the fixture's one unknown name a meaning, so every Session of it imports. */
const mapEveryName = (api: AppDataApi) => api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Barbell Squat"));

const pushAt = (date: number, title = "Push") => lyftaSession(title, date, lyftaDuration(0, 30, 0), [{ Exercise: "Pullups", Reps: 5 }]);

// A worker thread keeps its process's zone whatever TZ says. Only mutation testing runs these tests in one; `check` runs them all.
describe.skipIf(!isMainThread)("recognising a Session again, whatever the phone's time zone", () => {
  it("changes zones in this test run", () => {
    expect(inZone("America/New_York", () => new Date(2024, 0, 1).getTimezoneOffset())).toBe(300);
    expect(inZone("Europe/Berlin", () => new Date(2024, 0, 1).getTimezoneOffset())).toBe(-60);
  });

  it.each([
    ["Europe/Berlin", "Europe/Berlin"],
    ["Europe/Berlin", "Africa/Lagos"],
    ["Europe/Berlin", "America/New_York"],
    ["America/New_York", "Europe/Berlin"],
    ["Asia/Kolkata", "Pacific/Chatham"],
    ["Pacific/Kiritimati", "Pacific/Pago_Pago"],
    ["UTC", "Australia/Lord_Howe"],
  ])("imports only the new Session of an overlapping export, from %s to %s", (first, later) => {
    const api = createTestAppDataApi();
    mapEveryName(api);
    expect(inZone(first, () => api.importLyftaExport(fixture))).toMatchObject({ imported: 3, duplicates: 0 });

    expect(inZone(later, () => api.importLyftaExport(overlapping))).toMatchObject({ imported: 1, duplicates: 3, waitingForReview: 0 });
    expect(api.listSessions()).toHaveLength(4);
  });

  it("recognises an untitled Session again in another zone", () => {
    const api = createTestAppDataApi();
    const untitled = lyftaWorkbook(pushAt(serialIn2024(5, 2, 9), ""));
    inZone("Europe/Berlin", () => api.importLyftaExport(untitled));

    expect(inZone("Asia/Tokyo", () => api.importLyftaExport(untitled))).toMatchObject({ imported: 0, duplicates: 1 });
  });

  it("imports another Session that starts at the same instant in the zone it is read in", () => {
    const api = createTestAppDataApi();
    inZone("Europe/Berlin", () => api.importLyftaExport(lyftaWorkbook(pushAt(serialIn2024(5, 2, 18)))));

    // 17:00 in London is the instant 18:00 was in Berlin, but the export wrote another time.
    const london = inZone("Europe/London", () => api.importLyftaExport(lyftaWorkbook(pushAt(serialIn2024(5, 2, 17)))));
    expect(london).toMatchObject({ imported: 1, duplicates: 0 });
  });

  // Each pair is one clock-hour or one day apart, and lands on one instant where the clocks skipped.
  it.each([
    ["America/New_York", serialIn2024(3, 10, 2, 30), serialIn2024(3, 10, 3, 30)],
    ["Europe/Berlin", serialIn2024(3, 31, 2, 15), serialIn2024(3, 31, 3, 15)],
    ["Australia/Lord_Howe", serialIn2024(10, 6, 2, 10), serialIn2024(10, 6, 2, 40)],
    // Samoa skipped 30 December 2011.
    ["Pacific/Apia", 40907 + 9 / 24, 40908 + 9 / 24],
  ])("keeps two Sessions the export tells apart across a clock gap in %s", (zone, skipped, after) => {
    const api = createTestAppDataApi();
    const both = lyftaWorkbook([...pushAt(after), ...pushAt(skipped)]);
    inZone(zone, () => {
      expect(new Set(parseLyftaExport(both).sessions.map((s) => s.startedAt)).size).toBe(1);
      expect(api.importLyftaExport(both)).toMatchObject({ imported: 2, duplicates: 0 });
      expect(api.importLyftaExport(both)).toMatchObject({ imported: 0, duplicates: 2 });
    });
    expect(api.listSessions().map((s) => s.exercises[0].setLogs.length)).toEqual([1, 1]);
  });

  it("imports the second of such a pair when a later export brings it", () => {
    const api = createTestAppDataApi();
    inZone("America/New_York", () => {
      api.importLyftaExport(lyftaWorkbook(pushAt(serialIn2024(3, 10, 3, 30))));
      const later = lyftaWorkbook([...pushAt(serialIn2024(3, 10, 3, 30)), ...pushAt(serialIn2024(3, 10, 2, 30))]);
      expect(api.importLyftaExport(later)).toMatchObject({ imported: 1, duplicates: 1 });
    });
  });
});

type Expected = [ordinal: number, exercise: string, supersetId: string | null, amount: number];

/** What each row of one Session of the export says, in row order. */
const exportedRows = (rows: readonly LyftaFixtureRow[]): Expected[] =>
  rows.map((row, ordinal) => [
    ordinal,
    row.Exercise === "Imaginary Sled Contraption" ? "Barbell Squat" : String(row.Exercise),
    row["Superset id"] === undefined ? null : String(row["Superset id"]),
    Number(row.Reps ?? Math.round(Number(row.Time) * 24 * 60)),
  ]);

/** The same, rebuilt from what a stored Session's Set Logs and Cardio Logs keep. */
const storedRows = (session: ReturnType<AppDataApi["listSessions"]>[number]): Expected[] =>
  [
    ...session.exercises.flatMap((e) => e.setLogs.map((log) => ({ name: e.exerciseName!, amount: log.amount, source: log.source }))),
    ...session.cardioLogs.map((log) => ({ name: log.exerciseName!, amount: log.durationSeconds, source: log.source })),
  ]
    .map(({ name, amount, source }): Expected => [source!.ordinal, name, source!.supersetId, amount])
    .sort((a, b) => a[0] - b[0]);

const squat = (reps: number, superset?: number | string): LyftaFixtureRow => ({
  Exercise: "Barbell Squat",
  Weight: 60,
  Reps: reps,
  ...(superset !== undefined && { "Superset id": superset }),
});
const curl = (reps: number, superset?: number | string): LyftaFixtureRow => ({ ...squat(reps, superset), Exercise: "Hammer Curls" });
const walk = (minutes: number, superset?: number): LyftaFixtureRow => ({
  Exercise: "Walking, Treadmill",
  Time: lyftaTime(minutes, 0),
  ...(superset !== undefined && { "Superset id": superset }),
});
const row = (minutes: number, superset?: number): LyftaFixtureRow => ({ ...walk(minutes, superset), Exercise: "Rowing, Stationary" });
const hold = (seconds: number): LyftaFixtureRow => ({ Exercise: "Plank", "Superset id": 1, Time: lyftaTime(0, seconds) });

describe("keeping the export's row order and Superset ids", () => {
  it("keeps every row of every Session of the fixture", () => {
    const api = createTestAppDataApi();
    mapEveryName(api);
    api.importLyftaExport(fixture);

    const sessions = api.listSessions();
    expect(sessions.map((s) => s.title)).toEqual(["Upper Day", "Legs and Cardio", "Odd Machines"]);
    for (const session of sessions) {
      expect(storedRows(session)).toEqual(exportedRows(SYNTHETIC_LYFTA_ROWS.filter((r) => r.Title === session.title)));
    }
  });

  it.each<[string, LyftaFixtureRow[]]>([
    ["cardio before strength", [walk(5), squat(5)]],
    ["cardio between Exercises", [squat(5), walk(5), curl(8)]],
    ["cardio between sets of one Exercise", [squat(5), walk(5), squat(4)]],
    ["a Superset of one strength Exercise and cardio", [squat(5, 1), walk(5, 1)]],
    ["a Superset of two strength Exercises and cardio", [squat(5, 1), walk(5, 1), curl(8, 1)]],
    ["a Superset of cardio only", [walk(5, 1), row(3, 1), walk(4, 1)]],
    ["a Load Type changing back and forth in a Superset", [hold(30), { ...hold(0), Time: 0, Reps: 12 }, hold(40)]],
    ["a Superset id on rows apart", [squat(5, 1), curl(8), squat(4, 1)]],
    ["two Supersets taking turns", [squat(5, 1), curl(8, 2), squat(4, 1), curl(7, 2)]],
    ["an Exercise inside and outside a Superset", [squat(5), squat(4, 1), curl(8, 1), squat(3)]],
    ["a text Superset id", [squat(5, "a"), curl(8, "a")]],
    ["two cardio Exercises taking turns", [walk(5), row(3), walk(4), row(2)]],
  ])("keeps %s", (_, rows) => {
    const api = createTestAppDataApi();
    api.importLyftaExport(workbookOf(rows));

    expect(storedRows(api.listSessions()[0])).toEqual(exportedRows(rows));
  });

  it("counts a row it leaves out, so the others keep their places", () => {
    const api = createTestAppDataApi();
    api.importLyftaExport(workbookOf([squat(5), { Exercise: "Barbell Squat", Weight: 60 }, walk(5)]));

    expect(storedRows(api.listSessions()[0]).map(([ordinal]) => ordinal)).toEqual([0, 2]);
  });

  it("keeps a Set Log's place when it is edited, and gives none to one recorded in the app", () => {
    const api = createTestAppDataApi();
    api.importLyftaExport(workbookOf([walk(5), squat(5, 1)]));
    const [log] = api.listSessions()[0].exercises[0].setLogs;

    expect(api.updateSetLog(log.id, { setType: "working", measure: "reps", amount: 9, loadKg: kg(60), rir: null }).source).toEqual({
      ordinal: 1,
      supersetId: "1",
    });
    const session = api.startSession();
    const exercise = api.addSessionExercise(session.id, idOf(api, "Barbell Squat"));
    expect(api.recordSetLog(exercise.id, { setType: "working", measure: "reps", amount: 5, loadKg: kg(60), rir: null })).not.toHaveProperty(
      "source",
    );
  });
});

describe("warning about unknown Set Types", () => {
  const warningsAbout = (rows: LyftaFixtureRow[]) => {
    const api = createTestAppDataApi();
    mapEveryName(api);
    return api.importLyftaExport(lyftaWorkbook(rows)).warnings.filter((w) => w.startsWith("Unknown Set Type"));
  };

  const ofSet = (type: string) => `Unknown Set Type "${type}": 1 set was imported as working.`;
  const ofCardio = (type: string) => `Unknown Set Type "${type}": 1 Cardio Log was imported without it, as a Cardio Log has none.`;

  it.each(SYNTHETIC_LYFTA_ROWS.map((r, i) => [i + 2, r.Exercise, i] as const))(
    "warns about it on row %i of the fixture, %s",
    (_, exercise, at) => {
      const rows = SYNTHETIC_LYFTA_ROWS.map((r, i) => (i === at ? { ...r, "Set Type": "NEW_TYPE" } : r));

      expect(warningsAbout(rows).filter((w) => w.includes("NEW_TYPE"))).toEqual([
        exercise === "Walking, Treadmill" ? ofCardio("NEW_TYPE") : ofSet("NEW_TYPE"),
      ]);
    },
  );

  const session = (...sets: LyftaFixtureRow[]) => lyftaSession("Push", serialIn2024(5, 1, 9), lyftaDuration(0, 30, 0), sets);
  const typed = (set: LyftaFixtureRow, type: string): LyftaFixtureRow => ({ ...set, "Set Type": type });

  it("counts sets and Cardio Logs of one type apart", () => {
    const rows = session(typed(squat(5), "X"), typed(walk(5), "X"), typed(row(3), "X"));

    expect(warningsAbout(rows)).toEqual([
      ofSet("X"),
      'Unknown Set Type "X": 2 Cardio Logs were imported without it, as a Cardio Log has none.',
    ]);
  });

  it("warns about an empty Set Type on a Cardio Log", () => {
    expect(warningsAbout(session(typed(walk(5), "")))).toEqual([ofCardio("")]);
  });

  it("warns about it on a set kept in another measure than its Exercise's", () => {
    expect(warningsAbout(session(typed({ Exercise: "Plank", Reps: 12 }, "X")))).toEqual([ofSet("X")]);
  });

  it("says nothing of the type of a row it leaves out", () => {
    const rows = session(typed({ Exercise: "Walking, Treadmill", Distance: 1 }, "X"), typed({ Exercise: "Barbell Squat" }, "Y"));

    expect(warningsAbout(rows)).toEqual([]);
  });
});

const customNamed = (api: AppDataApi, name: string) =>
  api.createCustomExercise({
    name,
    movementPattern: "squat",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: [],
    equipment: "machine",
    requiredEquipment: ["machine"],
    loadType: "external",
    unilateral: false,
    notes: "",
    photoUri: null,
  });

/** What the review does when it creates a Custom Exercise for a name: the creation confirms that name. */
const createFor = (api: AppDataApi, name: string, displayName: string) =>
  api.rememberExerciseMapping("lyfta", name, customNamed(api, displayName).id);

/** One Session for each list of Exercise names, titled "A", "B", … in the order they were performed. */
const sessionsOf = (...sessions: string[][]) =>
  lyftaWorkbook(
    sessions.flatMap((names, day) =>
      lyftaSession(
        String.fromCharCode(65 + day),
        serialIn2024(5, day + 1, 9),
        lyftaDuration(0, 30, 0),
        names.map((name) => ({ Exercise: name, Weight: 20, Reps: 5 })),
      ),
    ),
  );

/** Each recorded Session as its title and, per set, the name of the Exercise it is recorded on and which kind it is. */
const recordedOn = (api: AppDataApi) =>
  api
    .listSessions()
    .map((s) => {
      const sets = s.exercises.flatMap((e) =>
        e.setLogs.map(() => `${e.exerciseName}${api.getExercise(e.exerciseId)!.custom ? " (custom)" : ""}`),
      );
      return `${s.title}: ${sets.join(", ")}`;
    })
    .sort();

interface Meanwhile {
  name: string;
  file: Uint8Array;
  /** What the library and the mappings hold before the file is first imported. */
  before?: (api: AppDataApi) => void;
  /** What happens during the review, before the waiting Sessions are imported. */
  review: (api: AppDataApi) => void;
  recorded: string[];
  unmatched: string[];
}

const PROWLER = "Prowler Push (Gym)";
const SLED = "Sled Push (Gym)";

describe("resuming an import after the library changed during its review", () => {
  it.each<Meanwhile>([
    {
      name: "keeps a Session waiting when the new Custom Exercise takes another unmatched name of it",
      file: sessionsOf([PROWLER, SLED]),
      review: (api) => createFor(api, PROWLER, SLED),
      recorded: [],
      unmatched: [SLED],
    },
    {
      name: "keeps another Session waiting when the new Custom Exercise takes its unmatched name",
      file: sessionsOf([PROWLER], [SLED]),
      review: (api) => createFor(api, PROWLER, SLED),
      recorded: [`A: ${SLED} (custom)`],
      unmatched: [SLED],
    },
    {
      name: "keeps it waiting when the display name only differs by the spaces around it",
      file: sessionsOf([PROWLER], [SLED]),
      review: (api) => createFor(api, PROWLER, `  ${SLED} `),
      recorded: [`A: ${SLED} (custom)`],
      unmatched: [SLED],
    },
    {
      name: "keeps an exact-matched name of the same Session on its bundled Exercise",
      file: sessionsOf([PROWLER, "Barbell Squat"]),
      review: (api) => createFor(api, PROWLER, "Barbell Squat"),
      recorded: ["A: Barbell Squat (custom), Barbell Squat"],
      unmatched: [],
    },
    {
      name: "keeps an exact-matched name of another waiting Session on its bundled Exercise",
      file: sessionsOf([PROWLER], ["Barbell Squat", SLED]),
      review: (api) => {
        createFor(api, PROWLER, "Barbell Squat");
        api.rememberExerciseMapping("lyfta", SLED, idOf(api, "Hammer Curls"));
      },
      recorded: ["A: Barbell Squat (custom)", "B: Barbell Squat, Hammer Curls"],
      unmatched: [],
    },
    {
      name: "lets an Exercise Mapping decide, whatever the new Custom Exercise is called",
      file: sessionsOf([PROWLER, SLED]),
      before: (api) => api.rememberExerciseMapping("lyfta", SLED, idOf(api, "Hammer Curls")),
      review: (api) => createFor(api, PROWLER, SLED),
      recorded: [`A: ${SLED} (custom), Hammer Curls`],
      unmatched: [],
    },
    {
      name: "keeps a name waiting when an Exercise is renamed to it",
      file: sessionsOf([SLED]),
      review: (api) => {
        const bundled = api.getExercise(idOf(api, "Barbell Squat"))!;
        api.updateExercise(bundled.id, { ...bundled, name: SLED });
      },
      recorded: [],
      unmatched: [SLED],
    },
    {
      name: "keeps an exact-matched name on its Exercise when that is renamed",
      file: sessionsOf([PROWLER, "Barbell Squat"]),
      review: (api) => {
        const bundled = api.getExercise(idOf(api, "Barbell Squat"))!;
        api.updateExercise(bundled.id, { ...bundled, name: "Back Squat" });
        api.rememberExerciseMapping("lyfta", PROWLER, idOf(api, "Hammer Curls"));
      },
      recorded: ["A: Hammer Curls, Back Squat"],
      unmatched: [],
    },
  ])("$name", ({ file, before, review, recorded, unmatched }) => {
    const api = createTestAppDataApi();
    before?.(api);
    const first = api.importLyftaExport(file);

    review(api);
    const resumed = api.resumeLyftaImport(first);

    expect(recordedOn(api)).toEqual(recorded);
    expect(resumed.unmatched.map((u) => u.name)).toEqual(unmatched);
    // Resuming again changes nothing: what the names meant is not forgotten in between.
    expect(api.resumeLyftaImport(resumed)).toEqual(resumed);
    expect(recordedOn(api)).toEqual(recorded);
  });

  it("imports the other name once it is confirmed too, on a later resume", () => {
    const api = createTestAppDataApi();
    const first = api.importLyftaExport(sessionsOf([PROWLER], [SLED]));
    createFor(api, PROWLER, SLED);
    const second = api.resumeLyftaImport(first);

    api.rememberExerciseMapping("lyfta", SLED, idOf(api, "Hammer Curls"));

    expect(api.resumeLyftaImport(second)).toMatchObject({ imported: 2, waitingForReview: 0, unmatched: [] });
    expect(recordedOn(api)).toEqual([`A: ${SLED} (custom)`, "B: Hammer Curls"]);
  });

  it("keeps the older of two same-named Custom Exercises for an exact-matched name", () => {
    const api = createTestAppDataApi();
    const older = customNamed(api, "Tyre Flip");
    const first = api.importLyftaExport(sessionsOf([PROWLER, "Tyre Flip"]));
    createFor(api, PROWLER, "Tyre Flip");
    api.resumeLyftaImport(first);

    // The sets stay two Exercises: the Prowler's on the new one, the flip's on the one it named at first.
    const [pushed, flip] = api.listSessions()[0].exercises;
    expect(flip.exerciseId).toBe(older.id);
    expect(pushed.exerciseId).not.toBe(older.id);
  });
});
