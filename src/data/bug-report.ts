import { count, getTableName, is, sql } from "drizzle-orm";
import { SQLiteTable, type BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { AppStateFacts } from "../domain/bug-report";
import * as schema from "./schema";

export type BugReportFacts = Pick<AppStateFacts, "schemaVersion" | "rowCounts" | "sessionInProgress" | "personalTexts">;

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** Every table of the schema, so a new one is counted without being listed here. */
const tables = Object.values(schema)
  .filter((value) => is(value, SQLiteTable))
  .sort((a, b) => getTableName(a).localeCompare(getTableName(b)));

/**
 * `exercises` holds every Exercise the app knows, bundled ones as they were and as the user edited them; their names,
 * ids and notes are part of the personal texts, as is every name and Session title in the database.
 */
export function readBugReportFacts(
  db: Database,
  exercises: readonly { id: string; name: string; notes?: string; photoUri?: string | null }[],
  sessionInProgress: boolean,
): BugReportFacts {
  // The migrator's own table, one row per migration applied.
  const [[schemaVersion]] = db.values<[number]>(sql`SELECT count(*) FROM __drizzle_migrations`);
  const named = [
    ...db.select({ text: schema.gymProfiles.name }).from(schema.gymProfiles).all(),
    ...db.select({ text: schema.programs.name }).from(schema.programs).all(),
    ...db.select({ text: schema.workoutTemplates.name }).from(schema.workoutTemplates).all(),
    ...db.select({ text: schema.sessions.title }).from(schema.sessions).all(),
  ];
  const personal = [...named.map((row) => row.text), ...exercises.flatMap((e) => [e.id, e.name, e.notes ?? "", e.photoUri ?? ""])];
  return {
    schemaVersion,
    rowCounts: Object.fromEntries(tables.map((table) => [getTableName(table), db.select({ rows: count() }).from(table).get()?.rows ?? 0])),
    sessionInProgress,
    // An error message's first line may quote one line of a longer note.
    personalTexts: personal.flatMap((text) => text.split("\n")),
  };
}
