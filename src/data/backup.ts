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
import { randomUuid } from "./ids";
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
  exerciseMappings: schema.exerciseMappings,
  weighIns: schema.weighIns,
};

/** Referring tables first, so clearing never leaves a row pointing at nothing. */
const CLEAR_ORDER = BACKUP_TABLES.reduceRight<BackupTable[]>((order, name) => order.concat(name), []);

/** The phone's files holding Custom Exercise photos, which live outside the database. */
export interface PhotoFiles {
  /** The photo's file name and content; null when there is no such file. */
  read(uri: string): Promise<{ fileName: string; base64: string } | null>;
  /** Saves a photo under this file name among the app's photos and returns where. */
  write(fileName: string, base64: string): Promise<string>;
  /** Removes the app's photo of this file name, whole or partly written; nothing happens when there is none. */
  remove(fileName: string): void;
}

export interface BackupApi {
  /** All the user's data: every table, and the photos of Custom Exercises. */
  createBackup(photos: PhotoFiles): Promise<Backup>;
  /** Replaces all data with the Backup's, or, when it cannot, throws and changes nothing. */
  restoreBackup(backup: Backup, photos: PhotoFiles): Promise<void>;
}

/**
 * A file name no photo has had: a restore never writes over a file the database may point at. Only the extension of the
 * old name is kept, so names do not grow from one restore to the next.
 */
const freshName = (fileName: string) => `${randomUuid()}${/\.[a-z0-9]{1,10}$/i.exec(fileName)?.[0] ?? ""}`;

/** Removes the photos a failed restore wrote. One that will not go is left: the reason for the failure matters more. */
function discard(fileNames: string[], photos: PhotoFiles): void {
  for (const fileName of fileNames) {
    try {
      photos.remove(fileName);
    } catch {
      // Nothing points at it.
    }
  }
}

export function createBackupApi(db: Database, now: () => number = () => Date.now()): BackupApi {
  /** Swaps every row for these in one transaction. */
  const replaceAll = (tables: Backup["tables"]) => {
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
  };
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
      // Photos first, each to a new file: until the transaction commits, nothing the database points at is touched.
      const written: string[] = [];
      try {
        const saved = new Map<unknown, string>();
        for (const { exerciseId, fileName, base64 } of backup.photos) {
          const name = freshName(fileName);
          // Noted before writing: a write that fails may leave part of the file.
          written.push(name);
          saved.set(exerciseId, await photos.write(name, base64));
        }
        // A photo's path belongs to the phone that made the Backup, so only a photo saved here is pointed at.
        const customExercises: BackupRow[] = backup.tables.customExercises.map((row) => ({ ...row, photoUri: saved.get(row.id) ?? null }));
        replaceAll({ ...backup.tables, customExercises });
      } catch (error) {
        discard(written, photos);
        throw error;
      }
    },
  };
}
