import { getTableColumns, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKUP_FORMAT, BACKUP_TABLES, parseBackup, serializeBackup, type Backup, type BackupTable } from "../domain/backup";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import { lyftaDuration, lyftaSession, lyftaTime, lyftaWorkbook, serialIn2024 } from "../domain/fixtures/synthetic-lyfta";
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
    remove(fileName) {
      delete files[fileName];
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

  api.addWeighIn({ weightKg: 81.4, recordedAt: 1_771_900_000_000 });
  api.rememberExerciseMapping("lyfta", "Bench Press (Barbell)", "Bench_Press");
  const imported = api.importLyftaExport(
    lyftaWorkbook(
      lyftaSession("Imported Push", serialIn2024(5, 1, 9), lyftaDuration(0, 30, 0), [
        { Exercise: "Bench Press (Barbell)", Weight: 60, Reps: 8, "Superset id": "invented-superset" },
        { Exercise: "Treadmill", Distance: 1.5, Time: lyftaTime(10, 0) },
      ]),
    ),
  );
  if (imported.imported !== 1) throw new Error(`the synthetic import recorded ${JSON.stringify(imported)}`);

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

/** What `everything` reads, with each photo told by the content of its file: a restored photo is a new file. */
const everythingWithPhotos = (api: AppDataApi, held: Record<string, string>): unknown =>
  JSON.parse(
    JSON.stringify(everything(api), (key, value: unknown) =>
      key === "photoUri" && typeof value === "string" ? { content: held[value.replace("photos/", "")] } : value,
    ),
  );

/** Every table's rows as the app data API backs them up, with photo paths, which differ by phone, left out. */
const rowsWithoutPhotoPaths = async (api: AppDataApi): Promise<unknown> => {
  const { tables } = await api.createBackup(phone().photos);
  return { ...tables, customExercises: tables.customExercises.map((row) => ({ ...row, photoUri: null })) };
};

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
    expect(everythingWithPhotos(target, restoredFiles)).toEqual(everythingWithPhotos(source, files));
    expect(Object.values(restoredFiles)).toEqual(Object.values(files));
    expect(await rowsWithoutPhotoPaths(target)).toEqual(await rowsWithoutPhotoPaths(source));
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
    const { files: restoredFiles } = await roundTrip(source, target);
    expect(everythingWithPhotos(target, restoredFiles)).toEqual(everythingWithPhotos(source, files));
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
    const seen = everythingWithPhotos(api, same.files);
    await api.restoreBackup(await api.createBackup(same.photos), same.photos);
    expect(everythingWithPhotos(api, same.files)).toEqual(seen);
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

/** A second Custom Exercise with a photo, so a restore has more than one file to write. */
const addRope = (api: AppDataApi) =>
  api.createCustomExercise({
    name: "Invented Rope",
    movementPattern: "carry",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: [],
    equipment: "other",
    requiredEquipment: ["other"],
    loadType: "time",
    unilateral: false,
    notes: "",
    photoUri: "photos/2-rope.png",
  });

/** The photos on the phone now, and the ones a Backup of the same database holds under the same file names. */
const LIVE = { "1-sled.jpg": "bGl2ZSBzbGVk", "2-rope.png": "bGl2ZSByb3Bl" };
const BACKED_UP = { "1-sled.jpg": "b2xkIHNsZWQ=", "2-rope.png": "b2xkIHJvcGU=" };

/** A phone whose database points at its two photos, and a Backup that would overwrite both if restored in place. */
async function samePhone() {
  const api = populated();
  addRope(api);
  const backup = await api.createBackup(phone({ ...BACKED_UP }).photos);
  return { api, backup, ...phone({ ...LIVE }) };
}

/** The photo path of each Custom Exercise, Sled's before Rope's. */
const photoUris = (api: AppDataApi) =>
  api
    .listExercises()
    .filter((e) => e.custom)
    .sort((a, b) => b.name.localeCompare(a.name))
    .map((e) => e.photoUri!);

describe("restoring photos", () => {
  it("writes each to a new file, leaving the files already there as they were", async () => {
    const { api, backup, files: held, photos } = await samePhone();
    const before = photoUris(api);
    await api.restoreBackup(backup, photos);
    expect(held).toMatchObject(LIVE);
    expect(photoUris(api).filter((uri) => before.includes(uri))).toEqual([]);
    expect(photoUris(api).map((uri) => held[uri.replace("photos/", "")])).toEqual(Object.values(BACKED_UP));
  });

  it("keeps each photo's content when the Backup holds two under one file name", async () => {
    const { api, backup, files: held, photos } = await samePhone();
    const sameName = { ...backup, photos: backup.photos.map((p) => ({ ...p, fileName: "1-sled.jpg" })) };
    await api.restoreBackup(sameName, photos);
    expect(held).toMatchObject(LIVE);
    expect(photoUris(api).map((uri) => held[uri.replace("photos/", "")])).toEqual(Object.values(BACKED_UP));
  });

  it("keeps the extension and does not lengthen the file name from one restore to the next", async () => {
    const { api, backup, photos } = await samePhone();
    await api.restoreBackup(backup, photos);
    const once = photoUris(api);
    await api.restoreBackup(await api.createBackup(photos), photos);
    const twice = photoUris(api);
    expect(twice.map((uri) => uri.slice(uri.lastIndexOf(".")))).toEqual([".jpg", ".png"]);
    expect(twice.map((uri) => uri.length)).toEqual(once.map((uri) => uri.length));
  });

  it.each(["sled", ".hidden", "sled.", "a.b c", `x.${"y".repeat(300)}`])("saves a photo named %s under a short new name", async (name) => {
    const { api, backup, files: held, photos } = await samePhone();
    await api.restoreBackup({ ...backup, photos: backup.photos.map((p) => ({ ...p, fileName: name })) }, photos);
    expect(photoUris(api).map((uri) => held[uri.replace("photos/", "")])).toEqual(Object.values(BACKED_UP));
    expect(photoUris(api).every((uri) => uri.length < 60)).toBe(true);
  });
});

describe("a restore that fails", () => {
  const UNCHANGED = "This Backup could not be restored; your data is unchanged.";

  /**
   * A restore onto the phone: why it failed, with every row and every file afterwards, and what those are when it did no
   * harm, for the reason given: the rows and photo bytes from before, and no file left over.
   */
  async function restoring(
    change: (backup: Backup) => Backup = (backup) => backup,
    breaking: (photos: PhotoFiles, held: Record<string, string>) => PhotoFiles = (photos) => photos,
  ) {
    const { api, backup, files: held, photos } = await samePhone();
    const before = everything(api);
    const reason = await api.restoreBackup(change(backup), breaking(photos, held)).then(
      () => "restored",
      (error: Error) => error.message,
    );
    return {
      after: { reason, rows: everything(api), files: held },
      harmless: (expected: string) => ({ reason: expected, rows: before, files: LIVE }),
    };
  }

  /** A disk that fills while writing the photo of this number, counting from 1: part of it is left behind. */
  const fillsAt =
    (failing: number) =>
    (photos: PhotoFiles, held: Record<string, string>): PhotoFiles => {
      let written = 0;
      return {
        ...photos,
        async write(fileName, base64) {
          if (++written < failing) return photos.write(fileName, base64);
          held[fileName] = base64.slice(0, 3);
          throw new Error("no space left");
        },
      };
    };

  it.each([1, 2])("leaves everything as it was when photo %i is only partly written", async (failing) => {
    const { after, harmless } = await restoring(undefined, fillsAt(failing));
    expect(after).toEqual(harmless("no space left"));
  });

  it("leaves everything as it was when a photo cannot be created at all", async () => {
    const { after, harmless } = await restoring(undefined, (photos) => ({
      ...photos,
      write: () => Promise.reject(new Error("no space left")),
    }));
    expect(after).toEqual(harmless("no space left"));
  });

  // A row of each table in turn is saved twice, so the transaction fails there, after the photos were written.
  it.each(BACKUP_TABLES)("leaves everything as it was when inserting into %s fails", async (table) => {
    const { after, harmless } = await restoring((backup) => ({
      ...backup,
      tables: { ...backup.tables, [table]: [...backup.tables[table], backup.tables[table][0]] },
    }));
    expect(after).toEqual(harmless(UNCHANGED));
  });

  it("leaves everything as it was when two Programs are active", async () => {
    const { after, harmless } = await restoring((backup) => ({
      ...backup,
      tables: { ...backup.tables, programs: backup.tables.programs.map((p) => ({ ...p, active: true })) },
    }));
    expect(after).toEqual(harmless(UNCHANGED));
  });

  it("still says why, and removes the other new files, when one cannot be removed", async () => {
    const { api, backup, files: held, photos } = await samePhone();
    const before = everything(api);
    let removals = 0;
    const stuck: PhotoFiles = {
      ...fillsAt(2)(photos, held),
      remove(fileName) {
        if (++removals === 1) throw new Error("cannot remove");
        photos.remove(fileName);
      },
    };
    await expect(api.restoreBackup(backup, stuck)).rejects.toThrow("no space left");
    expect(everything(api)).toEqual(before);
    expect(held).toMatchObject(LIVE);
    expect(Object.keys(held)).toHaveLength(Object.keys(LIVE).length + 1);
  });
});
