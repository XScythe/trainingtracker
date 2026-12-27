/**
 * The Backup: one JSON document holding all the user's data, with a format version. Any change to what it holds bumps
 * `BACKUP_VERSION`, adds a migration from the version before and keeps a frozen fixture of that version in the tests.
 */
export const BACKUP_VERSION = 12;

/** What a column holds; a trailing `?` allows null. `json` is an object or a list. */
type ColumnKind = `${"text" | "integer" | "real" | "boolean" | "json"}${"" | "?"}`;

/**
 * The tables and columns of the current format, as the app data API names them. A table comes after every table it refers
 * to, so a restore writes them in this order and clears them in the reverse.
 */
export const BACKUP_FORMAT = {
  settings: {
    id: "integer",
    weightUnit: "text?",
    defaultRestSeconds: "integer?",
    adaptRest: "boolean?",
    restVibration: "boolean?",
    restSound: "boolean?",
    goalProfile: "text?",
    trainingExperience: "text?",
    reminder: "text?",
    firstWeekday: "integer?",
  },
  gymProfiles: {
    id: "integer",
    name: "text",
    equipment: "json",
    barbellKg: "real",
    plates: "json",
    dumbbellIncrementKg: "real",
    dumbbellMaxKg: "real",
    machineStackStepKg: "real",
    machineStackMaxKg: "real",
    active: "boolean",
  },
  excludedExercises: { exerciseId: "text" },
  favoriteExercises: { exerciseId: "text" },
  customExercises: {
    id: "text",
    name: "text",
    movementPattern: "text",
    primaryMuscles: "json",
    secondaryMuscles: "json",
    equipment: "text?",
    requiredEquipment: "json",
    loadType: "text",
    unilateral: "boolean",
    notes: "text",
    photoUri: "text?",
    deleted: "boolean",
  },
  exerciseOverrides: { exerciseId: "text", metadata: "json" },
  programs: { id: "text", name: "text", goalProfile: "text", active: "boolean", trainingWeekdays: "json?", trainingTime: "integer?" },
  workoutTemplates: {
    id: "text",
    programId: "text",
    name: "text",
    position: "integer",
    pushedBackTo: "text?",
    expectedMinutes: "integer?",
  },
  exerciseSlots: {
    id: "text",
    workoutTemplateId: "text",
    position: "integer",
    exerciseId: "text",
    sets: "integer",
    prescribedFor: "text",
    targetMin: "real",
    targetMax: "real",
    rir: "integer?",
    restSeconds: "integer",
    loadKg: "real?",
    supersetId: "text?",
  },
  sessions: {
    id: "text",
    workoutTemplateId: "text?",
    title: "text",
    startedAt: "integer",
    endedAt: "integer?",
    restEndsAt: "integer?",
    restStartedAt: "integer?",
    restReason: "text?",
    restPausedAt: "integer?",
    effort: "integer?",
    expectedMinutes: "integer?",
    sourceStartedAt: "text?",
  },
  sessionExercises: {
    id: "text",
    sessionId: "text",
    position: "integer",
    exerciseId: "text",
    loadType: "text",
    unilateral: "boolean?",
    supersetId: "text?",
    status: "text",
    exerciseSlotId: "text?",
    prescription: "json?",
  },
  setLogs: {
    id: "text",
    sessionExerciseId: "text",
    position: "integer",
    setType: "text",
    measure: "text",
    amount: "real",
    loadKg: "real?",
    rir: "integer?",
    side: "text?",
    note: "text?",
    sourceOrdinal: "integer?",
    sourceSupersetId: "text?",
    recordedAt: "integer",
  },
  cardioLogs: {
    id: "text",
    sessionId: "text",
    position: "integer",
    exerciseId: "text",
    durationSeconds: "integer",
    distanceKm: "real?",
    intensity: "text",
    sourceOrdinal: "integer?",
    sourceSupersetId: "text?",
    recordedAt: "integer",
  },
  exerciseMappings: { source: "text", name: "text", exerciseId: "text" },
  weighIns: { id: "text", weightKg: "real", recordedAt: "integer" },
} as const satisfies Record<string, Record<string, ColumnKind>>;

export type BackupTable = keyof typeof BACKUP_FORMAT;

/** The tables of the current format, referred-to tables first. */
export const BACKUP_TABLES = Object.keys(BACKUP_FORMAT) as BackupTable[];

export type BackupRow = Record<string, unknown>;

/** A Custom Exercise's photo, carried in the Backup because the file it points to stays on the old phone. */
export interface BackupPhoto {
  exerciseId: string;
  /** The file's name only, without folders. */
  fileName: string;
  base64: string;
}

export interface Backup {
  backupVersion: typeof BACKUP_VERSION;
  /** Epoch milliseconds. */
  exportedAt: number;
  /** Each table's rows, in the order they were first saved. */
  tables: Record<BackupTable, BackupRow[]>;
  photos: BackupPhoto[];
}

/** Why a file cannot be restored, in words for the user. */
export class BackupError extends Error {
  override name = "BackupError";
}

const notABackup = () => new BackupError("This file is not a TrainingTracker Backup.");
const damaged = (problem: string) => new BackupError(`This Backup is damaged: ${problem}.`);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

type Document = Record<string, unknown>;

/** Adds the columns a table gained, with the value rows from before it have; leaves anything that is not a row as it is. */
const withColumns = (rows: unknown, added: BackupRow): unknown =>
  Array.isArray(rows) ? rows.map((row: unknown) => (isRecord(row) ? { ...added, ...row } : row)) : rows;

/** Each entry brings a document of that format version to the next one. Damage is left for the check that follows. */
const MIGRATIONS: Record<number, (document: Document) => Document> = {
  // Version 0 came before Cardio Logs, sides, the Rest Timer's saved rest, the default rest and photos.
  0: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return {
      ...document,
      backupVersion: 1,
      tables: {
        ...tables,
        settings: withColumns(tables.settings, { defaultRestSeconds: null }),
        sessions: withColumns(tables.sessions, { restEndsAt: null }),
        sessionExercises: withColumns(tables.sessionExercises, { unilateral: null }),
        setLogs: withColumns(tables.setLogs, { side: null }),
        cardioLogs: [],
      },
      photos: [],
    };
  },
  // Version 2 came before the Goal Profile and the Training Experience.
  2: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return {
      ...document,
      backupVersion: 3,
      tables: {
        ...tables,
        settings: withColumns(tables.settings, { goalProfile: null, trainingExperience: null }),
      },
    };
  },
  // Version 1 came before Weigh-ins, Exercise Mappings and the Lyfta import's source columns.
  1: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    const fromSource = { sourceOrdinal: null, sourceSupersetId: null };
    return {
      ...document,
      backupVersion: 2,
      tables: {
        ...tables,
        sessions: withColumns(tables.sessions, { sourceStartedAt: null }),
        setLogs: withColumns(tables.setLogs, fromSource),
        cardioLogs: withColumns(tables.cardioLogs, fromSource),
        exerciseMappings: [],
        weighIns: [],
      },
    };
  },
  // Version 3 came before notes on Set Logs.
  3: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return { ...document, backupVersion: 4, tables: { ...tables, setLogs: withColumns(tables.setLogs, { note: null }) } };
  },
  // Version 4 came before the rest adapted to the set, and the settings for it and for its alert.
  4: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return {
      ...document,
      backupVersion: 5,
      tables: {
        ...tables,
        settings: withColumns(tables.settings, { adaptRest: null, restVibration: null, restSound: null }),
        sessions: withColumns(tables.sessions, { restStartedAt: null, restReason: null }),
      },
    };
  },
  // Version 5 came before the Session Effort.
  5: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return { ...document, backupVersion: 6, tables: { ...tables, sessions: withColumns(tables.sessions, { effort: null }) } };
  },
  // Version 6 came before a rest could be paused.
  6: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return { ...document, backupVersion: 7, tables: { ...tables, sessions: withColumns(tables.sessions, { restPausedAt: null }) } };
  },
  // Version 7 came before Training Days, push-backs and the Reminder.
  7: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return {
      ...document,
      backupVersion: 8,
      tables: {
        ...tables,
        settings: withColumns(tables.settings, { reminder: null }),
        programs: withColumns(tables.programs, { trainingWeekdays: null, trainingTime: null }),
        workoutTemplates: withColumns(tables.workoutTemplates, { pushedBackTo: null }),
      },
    };
  },
  // Version 8 came before a Custom Exercise could be deleted.
  8: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return {
      ...document,
      backupVersion: 9,
      tables: { ...tables, customExercises: withColumns(tables.customExercises, { deleted: false }) },
    };
  },
  // Version 9 came before Favorite Exercises.
  9: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return { ...document, backupVersion: 10, tables: { ...tables, favoriteExercises: [] } };
  },
  // Version 10 came before the length a Session is expected to take.
  10: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return {
      ...document,
      backupVersion: 11,
      tables: {
        ...tables,
        workoutTemplates: withColumns(tables.workoutTemplates, { expectedMinutes: null }),
        sessions: withColumns(tables.sessions, { expectedMinutes: null }),
      },
    };
  },
  // Version 11 came before a week could begin on Sunday.
  11: (document) => {
    const tables = isRecord(document.tables) ? document.tables : {};
    return { ...document, backupVersion: 12, tables: { ...tables, settings: withColumns(tables.settings, { firstWeekday: null }) } };
  },
};

function holds(kind: ColumnKind, value: unknown): boolean {
  if (value === null) return kind.endsWith("?");
  switch (kind.replace("?", "") as "text" | "integer" | "real" | "boolean" | "json") {
    case "text":
      return typeof value === "string";
    case "integer":
      return Number.isInteger(value);
    case "real":
      return Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "json":
      return typeof value === "object";
  }
}

/** A table's rows with exactly the format's columns, each holding its kind of value; anything else in a row is left out. */
function rowsOf(table: BackupTable, rows: unknown): BackupRow[] {
  if (!Array.isArray(rows)) throw damaged(`${table} is missing`);
  const columns = Object.entries<ColumnKind>(BACKUP_FORMAT[table]);
  return rows.map((row: unknown, index) => {
    if (!isRecord(row)) throw damaged(`${table} row ${index + 1} is not a record`);
    return Object.fromEntries(
      columns.map(([column, kind]) => {
        const value = row[column];
        if (!holds(kind, value)) throw damaged(`${table} row ${index + 1} has no valid ${column}`);
        return [column, value];
      }),
    );
  });
}

const isFileName = (name: unknown): name is string => typeof name === "string" && !/^\.{0,2}$|[/\\]/.test(name);

function photoOf(photo: unknown, index: number): BackupPhoto {
  if (isRecord(photo)) {
    const { exerciseId, fileName, base64 } = photo;
    if (typeof exerciseId === "string" && isFileName(fileName) && typeof base64 === "string") return { exerciseId, fileName, base64 };
  }
  throw damaged(`photo ${index + 1} is incomplete`);
}

export function serializeBackup(backup: Backup): string {
  return JSON.stringify(backup);
}

/** Reads a Backup of the current format or any earlier one, migrated to the current; throws a `BackupError` otherwise. */
export function parseBackup(text: string): Backup {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw notABackup();
  }
  if (!isRecord(document)) throw notABackup();
  const version = document.backupVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) throw notABackup();
  if (version > BACKUP_VERSION) {
    throw new BackupError(
      `This Backup is format version ${version}, and this app reads up to version ${BACKUP_VERSION}. Update TrainingTracker, then restore it.`,
    );
  }
  let current = document;
  for (let from = version; from < BACKUP_VERSION; from++) {
    const migrate = MIGRATIONS[from];
    if (migrate === undefined) throw new Error(`no Backup migration from format version ${from}`);
    current = migrate(current);
  }
  const { exportedAt, tables, photos } = current;
  if (typeof exportedAt !== "number") throw damaged("it has no export time");
  if (!isRecord(tables)) throw damaged("it has no tables");
  if (!Array.isArray(photos)) throw damaged("it has no photo list");
  return {
    backupVersion: BACKUP_VERSION,
    exportedAt,
    tables: Object.fromEntries(BACKUP_TABLES.map((table) => [table, rowsOf(table, tables[table])])) as Backup["tables"],
    photos: photos.map(photoOf),
  };
}
