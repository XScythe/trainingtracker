import { getTableColumns, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKUP_FORMAT, parseBackup, serializeBackup, type Backup, type BackupTable } from "../domain/backup";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "./api";
import type { PhotoFiles } from "./backup";
import * as schema from "./schema";
import { openTestDatabase } from "./testing";

const exercise = (
  name: string,
  loadType: LoadType = "external",
  movementPattern: MovementPattern = "horizontal push",
): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern,
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});
const library = [
  exercise("Bench Press"),
  exercise("Dip", "bodyweight"),
  exercise("Curl"),
  exercise("Row"),
  exercise("Treadmill", "distance", "cardio"),
];

/** The photo folder of a phone: files by name, each at `photos/<name>`. */
const phone = (files: Record<string, string> = {}) => {
  const photos: PhotoFiles = {
    async read(uri) {
      const fileName = uri.replace("photos/", "");
      return fileName in files ? { fileName, base64: files[fileName] } : null;
    },
    async write(fileName, base64) {
      files[fileName] = base64;
      return `photos/${fileName}`;
    },
  };
  return { files, photos };
};

const open = () => createAppDataApi(openTestDatabase(), library);

/** A database with something in every table, through the app data API. */
function populated() {
  const api = open();
  api.setWeightUnit("lb");
  api.setDefaultRestSeconds(75);
  const home = api.createGymProfile(presetSettings("home-dumbbells"));
  const gym = api.createGymProfile(presetSettings("commercial"));
  api.setActiveGymProfile(gym.id);
  api.deleteGymProfile(home.id);
  api.createGymProfile(presetSettings("bodyweight"));
  api.excludeExercise("Curl");
  const sled = api.createCustomExercise({
    name: "Invented Sled",
    movementPattern: "carry",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: ["glutes"],
    equipment: "other",
    requiredEquipment: ["other"],
    loadType: "distance",
    unilateral: false,
    notes: 'a "heavy" one',
    photoUri: "photos/1-sled.jpg",
  });
  api.updateExercise("Row", { ...api.getExercise("Row")!, unilateral: true, notes: "one arm" });
  // Programs list in creation order, whatever their ids sort like.
  const later = api.createProgram({ name: "Zed", goalProfile: "Strength" });
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  api.setActiveProgram(program.id);
  api.addWorkoutTemplate(later.id, "Only day");
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.reorderWorkoutTemplates(program.id, [lower.id, upper.id]);
  const bench = api.addExerciseSlot(upper.id, "Bench_Press");
  const dip = api.addExerciseSlot(upper.id, "Dip");
  api.groupSuperset(upper.id, [bench.id, dip.id]);

  const first = api.startSession({ workoutTemplateId: upper.id });
  const [benched, dipped] = first.exercises;
  api.recordSetLog(benched.id, { setType: "warm-up", amount: 10, loadKg: 20, rir: null });
  api.recordSetLog(benched.id, { setType: "working", amount: 8, loadKg: 61.25, rir: 2 });
  api.recordSetLog(dipped.id, { setType: "failure", amount: 12, loadKg: null, rir: 0 });
  const rowed = api.addSessionExercise(first.id, "Row");
  api.recordSetLog(rowed.id, { setType: "working", amount: 9, loadKg: 30, rir: null, side: "left" });
  api.addCardioLog(first.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: 1.5, intensity: "easy" });
  api.finishSession(first.id);
  // Logged as bodyweight reps; the Exercise is a time hold from here on.
  api.updateExercise("Dip", { ...api.getExercise("Dip")!, loadType: "time" });

  const second = api.startSession({ workoutTemplateId: upper.id });
  api.swapSessionExercise(second.exercises[0].id, sled.id);
  api.skipSessionExercise(second.exercises[1].id);
  api.setRestEndsAt(second.id, 1_772_000_000_000);
  return api;
}

/** Everything the app shows, as read through the app data API. */
const everything = (api: AppDataApi) => ({
  weightUnit: api.getWeightUnit(),
  defaultRestSeconds: api.getDefaultRestSeconds(),
  gymProfiles: api.listGymProfiles(),
  exercises: api.listExercises(),
  excluded: api.listExercises({ excluded: true }),
  programs: api.listPrograms(),
  templates: api.listPrograms().map((p) => api.listWorkoutTemplates(p.id)),
  slots: api.listPrograms().flatMap((p) => api.listWorkoutTemplates(p.id).map((t) => api.listExerciseSlots(t.id))),
  sessions: api.listSessions(),
  unfinished: api.getUnfinishedSession(),
  nextUp: api.getNextUp(),
});

const files = { "1-sled.jpg": "c3ludGhldGlj" };

const roundTrip = async (from: AppDataApi, to: AppDataApi, source = phone({ ...files }), destination = phone()) => {
  const text = serializeBackup(await from.createBackup(source.photos));
  await to.restoreBackup(parseBackup(text), destination.photos);
  return destination;
};

const schemaTables = Object.entries(schema).filter((entry): entry is [BackupTable, (typeof schema)["settings"]] =>
  is(entry[1], SQLiteTable),
);

afterEach(() => {
  vi.useRealTimers();
});

describe("a Backup covers the schema", () => {
  // A new table fails here until the Backup format holds it, with a version bump and a migration.
  it("holds every table of the schema, with rows from each", async () => {
    const backup = await populated().createBackup(phone({ ...files }).photos);
    const names = schemaTables.map(([name]) => name);
    expect(names).not.toEqual([]);
    // Lists the tables the Backup omits, or holds no row of.
    expect(names.filter((name) => !backup.tables[name]?.length)).toEqual([]);
  });

  it("names every column of every table, with its type and whether it may be empty", () => {
    const kinds: Record<string, string> = {
      SQLiteInteger: "integer",
      SQLiteReal: "real",
      SQLiteText: "text",
      SQLiteTextJson: "json",
      SQLiteBoolean: "boolean",
    };
    const declared = Object.fromEntries(
      schemaTables.map(([name, table]) => [
        name,
        Object.fromEntries(
          Object.entries(getTableColumns(table)).map(([key, column]) => [key, `${kinds[column.columnType]}${column.notNull ? "" : "?"}`]),
        ),
      ]),
    );
    expect(BACKUP_FORMAT).toEqual(declared);
  });
});

describe("round trip", () => {
  it("restores a populated database unchanged on another phone", async () => {
    const source = populated();
    const target = open();
    const { files: restoredFiles } = await roundTrip(source, target);
    expect(everything(target)).toEqual(everything(source));
    expect(restoredFiles).toEqual(files);
    expect((await target.createBackup(phone(restoredFiles).photos)).tables).toEqual(
      (await source.createBackup(phone({ ...files }).photos)).tables,
    );
  });

  it("replaces all data already there", async () => {
    const source = populated();
    const target = open();
    target.setWeightUnit("kg");
    target.createGymProfile(presetSettings("commercial"));
    target.createGymProfile(presetSettings("blank"));
    target.excludeExercise("Bench_Press");
    target.addWorkoutTemplate(target.createProgram({ name: "Old", goalProfile: "Strength" }).id, "Old A");
    target.startSession();
    await roundTrip(source, target);
    expect(everything(target)).toEqual(everything(source));
  });

  it("empties the database from an empty Backup", async () => {
    const target = populated();
    await roundTrip(open(), target);
    expect(everything(target)).toEqual(everything(open()));
  });

  it("restores into the same database, which stays usable", async () => {
    const api = populated();
    const before = everything(api);
    const same = phone({ ...files });
    await api.restoreBackup(await api.createBackup(same.photos), same.photos);
    expect(everything(api)).toEqual(before);
    // The unfinished Session is resumed and finished, and new records follow the restored ones.
    api.finishSession(api.getUnfinishedSession()!.id);
    expect(api.createGymProfile(presetSettings("blank")).id).toBeGreaterThan(Math.max(...before.gymProfiles.map((p) => p.id)));
  });

  it("is stamped with when it was made", async () => {
    vi.useFakeTimers({ now: new Date("2026-03-02T10:00:00Z") });
    expect((await open().createBackup(phone().photos)).exportedAt).toBe(1_772_445_600_000);
  });
});

describe("Custom Exercise photos", () => {
  const photoOf = (api: AppDataApi) => api.listExercises().find((e) => e.custom)!.photoUri;

  it("carries the photo's content in the Backup and points the Exercise at the restored file", async () => {
    const source = populated();
    const backup = await source.createBackup(phone({ ...files }).photos);
    const sled = source.listExercises().find((e) => e.custom)!;
    expect(backup.photos).toEqual([{ exerciseId: sled.id, fileName: "1-sled.jpg", base64: "c3ludGhldGlj" }]);
  });

  it("restores an Exercise without a photo when its file was already gone", async () => {
    const source = populated();
    const target = open();
    const { files: restoredFiles } = await roundTrip(source, target, phone());
    expect(photoOf(target)).toBeNull();
    expect(restoredFiles).toEqual({});
  });
});

describe("a restore that fails", () => {
  const twoActivePrograms = async (): Promise<Backup> => {
    const backup = await populated().createBackup(phone().photos);
    return { ...backup, tables: { ...backup.tables, programs: backup.tables.programs.map((p) => ({ ...p, active: true })) } };
  };

  it("leaves the data as it was and says so", async () => {
    const api = populated();
    const before = everything(api);
    await expect(api.restoreBackup(await twoActivePrograms(), phone().photos)).rejects.toThrow(
      "This Backup could not be restored; your data is unchanged.",
    );
    expect(everything(api)).toEqual(before);
  });

  it("leaves the data as it was when a photo cannot be saved", async () => {
    const api = populated();
    const before = everything(api);
    const backup = await populated().createBackup(phone({ ...files }).photos);
    const full: PhotoFiles = { ...phone().photos, write: () => Promise.reject(new Error("no space left")) };
    await expect(api.restoreBackup(backup, full)).rejects.toThrow("no space left");
    expect(everything(api)).toEqual(before);
  });
});
