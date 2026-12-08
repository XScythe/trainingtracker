import { sql } from "drizzle-orm";
import type { BaseSQLiteDatabase, SQLiteTable } from "drizzle-orm/sqlite-core";
import {
  BACKUP_TABLES,
  BACKUP_VERSION,
  BackupError,
  type Backup,
  type BackupPhoto,
  type BackupRow,
  type BackupTable,
} from "../domain/backup";
import * as schema from "./schema";

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** The database table behind each table of the Backup format. */
const TABLES: Record<BackupTable, SQLiteTable> = {
  settings: schema.settings,
  gymProfiles: schema.gymProfiles,
  excludedExercises: schema.excludedExercises,
  customExercises: schema.customExercises,
  exerciseOverrides: schema.exerciseOverrides,
  programs: schema.programs,
  workoutTemplates: schema.workoutTemplates,
  exerciseSlots: schema.exerciseSlots,
  sessions: schema.sessions,
  sessionExercises: schema.sessionExercises,
  setLogs: schema.setLogs,
  cardioLogs: schema.cardioLogs,
};

/** Referring tables first, so clearing never leaves a row pointing at nothing. */
const CLEAR_ORDER = BACKUP_TABLES.reduceRight<BackupTable[]>((order, name) => order.concat(name), []);

/** The phone's files holding Custom Exercise photos, which live outside the database. */
export interface PhotoFiles {
  /** The photo's file name and content; null when there is no such file. */
  read(uri: string): Promise<{ fileName: string; base64: string } | null>;
  /** Saves a photo under its file name among the app's photos and returns where. */
  write(fileName: string, base64: string): Promise<string>;
}

export interface BackupApi {
  /** All the user's data: every table, and the photos of Custom Exercises. */
  createBackup(photos: PhotoFiles): Promise<Backup>;
  /** Replaces all data with the Backup's, or, when it cannot, throws and changes nothing. */
  restoreBackup(backup: Backup, photos: PhotoFiles): Promise<void>;
}

export function createBackupApi(db: Database, now: () => number = () => Date.now()): BackupApi {
  return {
    async createBackup(photos) {
      // Rows in the order they were first saved: lists that go by that order keep it after a restore.
      const tables = Object.fromEntries(
        BACKUP_TABLES.map((name) => [
          name,
          db
            .select()
            .from(TABLES[name])
            .orderBy(sql`rowid`)
            .all(),
        ]),
      ) as Backup["tables"];
      const found: BackupPhoto[] = [];
      for (const { id, photoUri } of tables.customExercises as { id: string; photoUri: string | null }[]) {
        const photo = photoUri === null ? null : await photos.read(photoUri);
        if (photo) found.push({ exerciseId: id, ...photo });
      }
      return { backupVersion: BACKUP_VERSION, exportedAt: now(), tables, photos: found };
    },
    async restoreBackup(backup, photos) {
      // Photos first: if one cannot be saved, the database has not been touched.
      const saved = new Map<unknown, string>();
      for (const { exerciseId, fileName, base64 } of backup.photos) saved.set(exerciseId, await photos.write(fileName, base64));
      // A photo's path belongs to the phone that made the Backup, so only a photo saved here is pointed at.
      const customExercises: BackupRow[] = backup.tables.customExercises.map((row) => ({ ...row, photoUri: saved.get(row.id) ?? null }));
      const tables = { ...backup.tables, customExercises };
      try {
        db.transaction((tx) => {
          for (const name of CLEAR_ORDER) tx.delete(TABLES[name]).run();
          for (const name of BACKUP_TABLES) {
            for (const row of tables[name]) tx.insert(TABLES[name]).values(row).run();
          }
        });
      } catch (cause) {
        throw new BackupError("This Backup could not be restored; your data is unchanged.", { cause });
      }
    },
  };
}
