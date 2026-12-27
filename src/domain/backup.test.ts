import { describe, expect, it } from "vitest";
import { BACKUP_VERSION, parseBackup, serializeBackup } from "./backup";
import v0 from "./fixtures/synthetic-backup-v0.json";
import v1 from "./fixtures/synthetic-backup-v1.json";
import v2 from "./fixtures/synthetic-backup-v2.json";
import v3 from "./fixtures/synthetic-backup-v3.json";
import v4 from "./fixtures/synthetic-backup-v4.json";
import v5 from "./fixtures/synthetic-backup-v5.json";
import v6 from "./fixtures/synthetic-backup-v6.json";
import v7 from "./fixtures/synthetic-backup-v7.json";
import v8 from "./fixtures/synthetic-backup-v8.json";
import v9 from "./fixtures/synthetic-backup-v9.json";
import v10 from "./fixtures/synthetic-backup-v10.json";
import v11 from "./fixtures/synthetic-backup-v11.json";
import v12 from "./fixtures/synthetic-backup-v12.json";

const text = (document: unknown) => JSON.stringify(document);
/** The version 12 fixture with one change, to damage it. */
const damaged = (change: (copy: Record<string, any>) => void) => {
  const copy = structuredClone(v12) as Record<string, any>;
  change(copy);
  return text(copy);
};

describe("serialise and parse", () => {
  it("reads a version 12 Backup as written", () => {
    expect(parseBackup(text(v12))).toEqual(v12);
  });

  it("writes a Backup that reads back the same", () => {
    const backup = parseBackup(text(v12));
    expect(parseBackup(serializeBackup(backup))).toEqual(backup);
    expect(JSON.parse(serializeBackup(backup))).toEqual(v12);
  });

  it("is at version 12", () => {
    expect(BACKUP_VERSION).toBe(12);
  });
});

/** What Backups from before version 5 did not hold. */
const noRestSettings = { adaptRest: null, restVibration: null, restSound: null };
const noRestStart = { restStartedAt: null, restReason: null, restPausedAt: null, effort: null };

type Rows = Record<string, unknown>[];
/** The tables with what Backups from before version 12 did not hold: the weekday a week begins with. */
const noFirstWeekday = <T extends { settings: Rows }>(tables: T) => ({
  ...tables,
  settings: tables.settings.map((row) => ({ ...row, firstWeekday: null })),
});
/** The same for those from before version 11, which did not hold how long a Session is expected to take. */
const noLengths = <T extends { settings: Rows; workoutTemplates: Rows; sessions: Rows }>(tables: T) => ({
  ...noFirstWeekday(tables),
  workoutTemplates: tables.workoutTemplates.map((row) => ({ ...row, expectedMinutes: null })),
  sessions: tables.sessions.map((row) => ({ ...row, expectedMinutes: null })),
});
/** The same for those from before version 10, which had no Favorite Exercises. */
const noFavorites = <T extends { settings: Rows; workoutTemplates: Rows; sessions: Rows }>(tables: T) => ({
  ...noLengths(tables),
  favoriteExercises: [],
});
/** The same for those from before version 9, in which no Custom Exercise could be deleted. */
const nothingDeleted = <T extends { settings: Rows; customExercises: Rows; workoutTemplates: Rows; sessions: Rows }>(tables: T) => ({
  ...noFavorites(tables),
  customExercises: tables.customExercises.map((row) => ({ ...row, deleted: false })),
});
/** The same for those from before version 8, which had no Training Days, push-backs and Reminder either. */
const withoutDays = <T extends { settings: Rows; programs: Rows; workoutTemplates: Rows; customExercises: Rows; sessions: Rows }>(
  tables: T,
) => ({
  ...nothingDeleted(tables),
  settings: tables.settings.map((row) => ({ ...row, reminder: null, firstWeekday: null })),
  programs: tables.programs.map((row) => ({ ...row, trainingWeekdays: null, trainingTime: null })),
  workoutTemplates: tables.workoutTemplates.map((row) => ({ ...row, pushedBackTo: null, expectedMinutes: null })),
});

describe("older format versions", () => {
  it("migrates the version 0 fixture, filling what that version did not record", () => {
    const backup = parseBackup(text(v0));
    expect(backup.backupVersion).toBe(12);
    expect(backup.exportedAt).toBe(v0.exportedAt);
    expect(backup.tables.settings).toEqual([
      {
        id: 1,
        weightUnit: "lb",
        defaultRestSeconds: null,
        goalProfile: null,
        trainingExperience: null,
        reminder: null,
        firstWeekday: null,
        ...noRestSettings,
      },
    ]);
    expect(backup.tables.sessions).toEqual([
      { ...v0.tables.sessions[0], restEndsAt: null, sourceStartedAt: null, expectedMinutes: null, ...noRestStart },
    ]);
    expect(backup.tables.sessionExercises).toEqual([{ ...v0.tables.sessionExercises[0], unilateral: null }]);
    expect(backup.tables.setLogs).toEqual([
      { ...v0.tables.setLogs[0], side: null, note: null, sourceOrdinal: null, sourceSupersetId: null },
    ]);
    expect(backup.tables.cardioLogs).toEqual([]);
    expect(backup.tables.exerciseMappings).toEqual([]);
    expect(backup.tables.weighIns).toEqual([]);
    expect(backup.photos).toEqual([]);
  });

  it("migrates the version 2 fixture: no Goal Profile, Training Experience or note was recorded", () => {
    expect(parseBackup(text(v2))).toEqual({
      ...v2,
      backupVersion: 12,
      tables: withoutDays({
        ...v2.tables,
        sessions: v2.tables.sessions.map((row) => ({ ...row, ...noRestStart })),
        settings: v2.tables.settings.map((row) => ({ ...row, goalProfile: null, trainingExperience: null, ...noRestSettings })),
        setLogs: v2.tables.setLogs.map((row) => ({ ...row, note: null })),
      }),
    });
  });

  it("migrates the version 1 fixture: no Weigh-ins or Exercise Mappings, and nothing came from an Import Source", () => {
    const backup = parseBackup(text(v1));
    const fromSource = { sourceOrdinal: null, sourceSupersetId: null };
    expect(backup).toEqual({
      ...v1,
      backupVersion: 12,
      tables: withoutDays({
        ...v1.tables,
        settings: v1.tables.settings.map((row) => ({ ...row, goalProfile: null, trainingExperience: null, ...noRestSettings })),
        sessions: v1.tables.sessions.map((row) => ({ ...row, sourceStartedAt: null, ...noRestStart })),
        setLogs: v1.tables.setLogs.map((row) => ({ ...row, ...fromSource, note: null })),
        cardioLogs: v1.tables.cardioLogs.map((row) => ({ ...row, ...fromSource })),
        exerciseMappings: [],
        weighIns: [],
      }),
    });
  });

  it("migrates the version 3 fixture: its Set Logs have no note", () => {
    expect(parseBackup(text(v3))).toEqual({
      ...v3,
      backupVersion: 12,
      tables: withoutDays({
        ...v3.tables,
        settings: v3.tables.settings.map((row) => ({ ...row, ...noRestSettings })),
        sessions: v3.tables.sessions.map((row) => ({ ...row, ...noRestStart })),
        setLogs: v3.tables.setLogs.map((row) => ({ ...row, note: null })),
      }),
    });
  });

  it("migrates the version 4 fixture: no rest had a start or a reason, and nothing was set for its alert", () => {
    expect(parseBackup(text(v4))).toEqual({
      ...v4,
      backupVersion: 12,
      tables: withoutDays({
        ...v4.tables,
        settings: v4.tables.settings.map((row) => ({ ...row, ...noRestSettings })),
        sessions: v4.tables.sessions.map((row) => ({ ...row, ...noRestStart })),
      }),
    });
  });

  it("migrates the version 5 fixture: no Session was asked how hard it was", () => {
    expect(parseBackup(text(v5))).toEqual({
      ...v5,
      backupVersion: 12,
      tables: withoutDays({ ...v5.tables, sessions: v5.tables.sessions.map((row) => ({ ...row, effort: null, restPausedAt: null })) }),
    });
  });

  it("migrates the version 6 fixture: no rest could be paused", () => {
    expect(parseBackup(text(v6))).toEqual({
      ...v6,
      backupVersion: 12,
      tables: withoutDays({ ...v6.tables, sessions: v6.tables.sessions.map((row) => ({ ...row, restPausedAt: null })) }),
    });
  });

  it("migrates the version 7 fixture: a Program had an order and no days", () => {
    expect(parseBackup(text(v7))).toEqual({ ...v7, backupVersion: 12, tables: withoutDays(v7.tables) });
  });

  it("migrates the version 8 fixture: no Custom Exercise could be deleted", () => {
    expect(parseBackup(text(v8))).toEqual({ ...v8, backupVersion: 12, tables: nothingDeleted(v8.tables) });
  });

  it("migrates the version 9 fixture: no Exercise was a favorite", () => {
    expect(parseBackup(text(v9))).toEqual({ ...v9, backupVersion: 12, tables: noFavorites(v9.tables) });
  });

  it("migrates the version 10 fixture: no Session was expected to take a time", () => {
    expect(parseBackup(text(v10))).toEqual({ ...v10, backupVersion: 12, tables: noLengths(v10.tables) });
  });

  it("migrates the version 11 fixture: a week began on Monday", () => {
    expect(parseBackup(text(v11))).toEqual({ ...v11, backupVersion: 12, tables: noFirstWeekday(v11.tables) });
  });

  // Every version before the current one needs a frozen fixture here; a version bump adds its predecessor's.
  const fixtures: Record<number, unknown> = {
    0: v0,
    1: v1,
    2: v2,
    3: v3,
    4: v4,
    5: v5,
    6: v6,
    7: v7,
    8: v8,
    9: v9,
    10: v10,
    11: v11,
    12: v12,
  };
  it.each(Array.from({ length: BACKUP_VERSION + 1 }, (_, version) => version))("reads format version %i", (version) => {
    expect(fixtures[version]).toMatchObject({ backupVersion: version });
    expect(parseBackup(text(fixtures[version])).backupVersion).toBe(BACKUP_VERSION);
  });
});

describe("files it will not restore", () => {
  it("rejects a Backup from a newer version of the app, saying what to do", () => {
    expect(() => parseBackup(text({ ...v12, backupVersion: 13 }))).toThrow(
      "This Backup is format version 13, and this app reads up to version 12. Update TrainingTracker, then restore it.",
    );
  });

  it.each([
    ["text that is not JSON", "Date,Set\n1,2"],
    ["JSON that is not an object", "[1, 2]"],
    ["an object without a format version", text({ tables: {} })],
    ["a negative format version", text({ ...v12, backupVersion: -1 })],
    ["a fractional format version", text({ ...v12, backupVersion: 0.5 })],
  ])("rejects %s as not a Backup", (_what, content) => {
    expect(() => parseBackup(content)).toThrow("This file is not a TrainingTracker Backup.");
  });

  it.each<[string, (copy: Record<string, any>) => void, string]>([
    ["a missing table", (b) => delete b.tables.setLogs, "setLogs is missing"],
    ["a row that is not an object", (b) => (b.tables.programs = [7]), "programs row 1 is not a record"],
    ["a missing value", (b) => delete b.tables.setLogs[0].amount, "setLogs row 1 has no valid amount"],
    ["a value of the wrong type", (b) => (b.tables.setLogs[0].amount = "10"), "setLogs row 1 has no valid amount"],
    ["a fraction where a whole number belongs", (b) => (b.tables.sessions[0].startedAt = 1.5), "sessions row 1 has no valid startedAt"],
    ["a null that is not allowed", (b) => (b.tables.programs[0].name = null), "programs row 1 has no valid name"],
    ["a flag that is not true or false", (b) => (b.tables.programs[0].active = 1), "programs row 1 has no valid active"],
    ["a list that is not one", (b) => (b.tables.gymProfiles[0].equipment = "barbell"), "gymProfiles row 1 has no valid equipment"],
    ["no export time", (b) => delete b.exportedAt, "it has no export time"],
    ["no tables", (b) => delete b.tables, "it has no tables"],
    ["no photo list", (b) => delete b.photos, "it has no photo list"],
    ["a photo without its content", (b) => delete b.photos[0].base64, "photo 1 is incomplete"],
    ["a photo name that leaves the photo folder", (b) => (b.photos[0].fileName = "../evil.jpg"), "photo 1 is incomplete"],
    ["a photo name that is a folder", (b) => (b.photos[0].fileName = ".."), "photo 1 is incomplete"],
  ])("rejects %s as damaged", (_what, change, problem) => {
    expect(() => parseBackup(damaged(change))).toThrow(`This Backup is damaged: ${problem}.`);
  });

  it("rejects an older Backup that lacks a table, rather than migrating it", () => {
    const copy = structuredClone(v0) as { tables: Record<string, unknown> };
    delete copy.tables.setLogs;
    expect(() => parseBackup(text(copy))).toThrow("This Backup is damaged: setLogs is missing.");
  });

  it("throws a BackupError, so a screen can tell it from a bug", () => {
    expect(() => parseBackup("nonsense")).toThrow(expect.objectContaining({ name: "BackupError" }));
  });
});
