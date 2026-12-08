import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  lyftaDuration,
  lyftaSession,
  lyftaWorkbook,
  serialIn2024,
  SYNTHETIC_LYFTA_ROWS,
  type LyftaFixtureRow,
} from "../domain/fixtures/synthetic-lyfta";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type AppDataApi } from "./api";
import { createTestAppDataApi, migrateToLatest, openTestDatabase } from "./testing";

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

    expect(summary).toEqual({
      imported: 2,
      duplicates: 0,
      waitingForReview: 1,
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

    expect(api.importLyftaExport(fixture)).toEqual({ imported: 0, duplicates: 2, waitingForReview: 1, warnings: [] });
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
    expect(api.updateSetLog(row.setLogs[0].id, { setType: "working", amount: 9, loadKg: 24, rir: 2 })).toMatchObject({ amount: 9 });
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
    const db = openTestDatabase({ version: 10 });
    const startedAt = localTime(3, 6, 18, 0);
    db.run(
      sql`INSERT INTO sessions (id, title, started_at, ended_at) VALUES ('old', 'Legs and Cardio', ${startedAt}, ${startedAt + 1000})`,
    );

    migrateToLatest(db);
    const api = createAppDataApi(db);
    api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Barbell Squat"));

    expect(api.importLyftaExport(fixture)).toMatchObject({ imported: 2, duplicates: 1, waitingForReview: 0 });
    expect(api.getSession("old")).toMatchObject({ title: "Legs and Cardio", startedAt, exercises: [] });
  });
});
