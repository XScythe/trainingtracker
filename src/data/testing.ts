import Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { createAppDataApi } from "./api";
import * as schema from "./schema";

const migrationsFolder = path.join(__dirname, "..", "..", "drizzle");

type Reader = (...values: unknown[]) => unknown;
type Watcher = (table: string, rows: number) => void;
const watchers = new WeakMap<object, Set<Watcher>>();

/** `client`, with each run of a statement that reads told to its watchers: a statement prepared once is run many times. */
const watched = (client: Database.Database): Database.Database => {
  const own = new Set<Watcher>();
  watchers.set(client, own);
  const prepare = client.prepare.bind(client) as (text: string) => Record<"all" | "get", Reader>;
  const watchedPrepare = (text: string) => {
    const statement = prepare(text);
    const table = /from "(\w+)"/i.exec(text)?.[1];
    if (table === undefined) return statement;
    const tell = (rows: number) => {
      for (const watcher of own) watcher(table, rows);
    };
    const all = statement.all.bind(statement);
    const get = statement.get.bind(statement);
    statement.all = (...values) => {
      const rows = all(...values) as unknown[];
      tell(rows.length);
      return rows;
    };
    statement.get = (...values) => {
      const row = get(...values);
      tell(row === undefined ? 0 : 1);
      return row;
    };
    return statement;
  };
  return Object.assign(client, { prepare: watchedPrepare });
};

/** Tells `onRead` how many rows each query of `table` gives from now on, until the function it returns is called. */
export function watchReads(db: ReturnType<typeof openTestDatabase>, table: string, onRead: (rows: number) => void): () => void {
  const own = watchers.get(db.$client)!;
  const watcher: Watcher = (from, rows) => {
    if (from === table) onRead(rows);
  };
  own.add(watcher);
  return () => void own.delete(watcher);
}

/** An empty database at the latest version, as bytes: running every migration for each test took 40% of the unit tests' time. */
let latest: Buffer | undefined;

/**
 * SQLite with the real migrations applied (all of them, or only the first `version`): in memory, or in
 * `file` so a test can close the database and open it again.
 */
export function openTestDatabase(options: { version?: number; file?: string } = {}) {
  if (options.version === undefined && options.file === undefined) {
    if (!latest) {
      const migrated = new Database(":memory:");
      migrate(drizzle(migrated), { migrationsFolder });
      latest = migrated.serialize();
      migrated.close();
    }
    return drizzle(watched(new Database(latest)), { schema });
  }
  const db = drizzle(watched(new Database(options.file ?? ":memory:")), { schema });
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

/** The columns newer than the oldest schema a test seeds through the app data API, by table. */
const NEWER_COLUMNS = {
  settings: {
    default_rest_seconds: "integer",
    goal_profile: "text",
    training_experience: "text",
    adapt_rest: "integer",
    rest_vibration: "integer",
    rest_sound: "integer",
    reminder: "text",
    first_weekday: "integer",
  },
  programs: { training_weekdays: "text", training_time: "integer" },
  workout_templates: { pushed_back_to: "text", expected_minutes: "integer" },
  sessions: { expected_minutes: "integer" },
  custom_exercises: { deleted: "integer DEFAULT false NOT NULL" },
};

/** The tables newer than that which it reads. */
const NEWER_TABLES = { favorite_exercises: "exercise_id text PRIMARY KEY NOT NULL" };

/**
 * Seeds a database left at an earlier schema version through the app data API, which reads and writes the latest columns
 * and tables (a new Exercise Slot reads the Training Experience). They exist only while seeding, so the migrations still add them.
 */
export function seedAtOldVersion<T>(db: ReturnType<typeof openTestDatabase>, seed: () => T): T {
  const added = Object.entries(NEWER_COLUMNS).flatMap(([table, columns]) => {
    const existing = new Set(db.all<{ name: string }>(sql`SELECT name FROM pragma_table_info(${table})`).map((c) => c.name));
    return Object.entries(columns).flatMap(([column, type]) => (existing.has(column) ? [] : [{ table, column, type }]));
  });
  for (const { table, column, type } of added) db.run(sql.raw(`ALTER TABLE ${table} ADD ${column} ${type}`));
  const tables = Object.entries(NEWER_TABLES).filter(([name]) => db.all(sql`SELECT 1 FROM pragma_table_info(${name})`).length === 0);
  for (const [name, columns] of tables) db.run(sql.raw(`CREATE TABLE ${name} (${columns})`));
  const seeded = seed();
  for (const [name] of tables) db.run(sql.raw(`DROP TABLE ${name}`));
  for (const { table, column } of added) db.run(sql.raw(`ALTER TABLE ${table} DROP COLUMN ${column}`));
  return seeded;
}

export function createTestAppDataApi() {
  return createAppDataApi(openTestDatabase());
}

/**
 * What `read` loaded from `table`: how many queries went to it, and how many of its rows they gave. A subquery's tables are not
 * counted, only the one the rows come from. A query is a round trip to native code on the phone, so this is what a read costs.
 */
export function countReads(db: ReturnType<typeof openTestDatabase>, table: string, read: () => unknown): { queries: number; rows: number } {
  const counted = { queries: 0, rows: 0 };
  const stop = watchReads(db, table, (rows) => {
    counted.queries += 1;
    counted.rows += rows;
  });
  try {
    read();
  } finally {
    stop();
  }
  return counted;
}
