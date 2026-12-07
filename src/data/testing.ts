import Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { createAppDataApi } from "./api";
import * as schema from "./schema";

const migrationsFolder = path.join(__dirname, "..", "..", "drizzle");

/**
 * SQLite with the real migrations applied (all of them, or only the first `version`): in memory, or in
 * `file` so a test can close the database and open it again.
 */
export function openTestDatabase(options: { version?: number; file?: string } = {}) {
  const db = drizzle(new Database(options.file ?? ":memory:"), { schema });
  const migrations = readMigrationFiles({ migrationsFolder });
  const version = options.version ?? migrations.length;
  if (version >= migrations.length) {
    migrate(db, { migrationsFolder });
  } else {
    // Drizzle's public migrator always applies every migration, so partial versions use its dialect.
    const internals = db as unknown as {
      dialect: { migrate(m: typeof migrations, session: unknown, config: object): void };
      session: unknown;
    };
    internals.dialect.migrate(migrations.slice(0, version), internals.session, {});
  }
  return db;
}

/** Brings a database created at an earlier schema version up to the latest. */
export function migrateToLatest(db: ReturnType<typeof openTestDatabase>) {
  migrate(db, { migrationsFolder });
}

/**
 * Saves the weight unit by raw SQL, for a database left at an earlier schema version: the app data
 * API reads and writes the latest schema's columns, so it cannot touch an older settings table.
 */
export function setWeightUnitAtOldVersion(db: ReturnType<typeof openTestDatabase>, unit: "kg" | "lb") {
  db.run(sql`INSERT INTO settings (id, weight_unit) VALUES (1, ${unit}) ON CONFLICT (id) DO UPDATE SET weight_unit = ${unit}`);
}

export function createTestAppDataApi() {
  return createAppDataApi(openTestDatabase());
}
