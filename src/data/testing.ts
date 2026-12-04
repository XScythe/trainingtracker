import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { createAppDataApi, type AppDatabase } from "./api";
import * as schema from "./schema";

const migrationsFolder = path.join(__dirname, "..", "..", "drizzle");

export function migrationCount(): number {
  return readMigrationFiles({ migrationsFolder }).length;
}

/** In-memory SQLite with the real migrations applied (all of them, or only the first `version`). */
export function openTestDatabase(options: { version?: number } = {}) {
  const db = drizzle(new Database(":memory:"), { schema });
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
  return db as AppDatabase & typeof db;
}

/** Brings a database created at an earlier schema version up to the latest. */
export function migrateToLatest(db: ReturnType<typeof openTestDatabase>) {
  migrate(db, { migrationsFolder });
}

export function createTestAppDataApi() {
  return createAppDataApi(openTestDatabase());
}
