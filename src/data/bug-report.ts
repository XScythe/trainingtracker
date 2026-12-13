import { count, getTableName, is, sql } from "drizzle-orm";
import { SQLiteTable, type BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { AppStateFacts } from "../domain/bug-report";
import * as schema from "./schema";

export type BugReportFacts = Pick<AppStateFacts, "schemaVersion" | "rowCounts" | "sessionInProgress">;

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** Every table of the schema, so a new one is counted without being listed here. */
const tables = Object.values(schema)
  .filter((value) => is(value, SQLiteTable))
  .sort((a, b) => getTableName(a).localeCompare(getTableName(b)));

export function readBugReportFacts(db: Database, sessionInProgress: boolean): BugReportFacts {
  // The migrator's own table, one row per migration applied.
  const schemaVersion = db.values<[number]>(sql`SELECT count(*) FROM __drizzle_migrations`)[0]?.[0] ?? 0;
  return {
    schemaVersion,
    rowCounts: Object.fromEntries(tables.map((table) => [getTableName(table), db.select({ rows: count() }).from(table).get()?.rows ?? 0])),
    sessionInProgress,
  };
}
