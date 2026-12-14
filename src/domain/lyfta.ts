/**
 * Lyfta's xlsx export, one of the Import Sources: one sheet, one row per set, each row repeating its Session's title,
 * date and duration. Weights are in kg and distances in km.
 */
import type { SetType } from "./set-log";
import { kg, km, type Kg, type Km } from "./units";
import { readFirstSheet, type Cell } from "./xlsx";

const COLUMNS = ["Title", "Date", "Duration", "Exercise", "Superset id", "Weight", "Reps", "Distance", "Time", "Set Type"] as const;

type Column = (typeof COLUMNS)[number];

/** One set as the export records it. What it did not record is null. */
export interface LyftaRow {
  exerciseName: string;
  /** Rows of a Session sharing it are one Superset; null for none. */
  supersetId: string | null;
  weightKg: Kg | null;
  /** A whole number from 1. */
  reps: number | null;
  distanceKm: Km | null;
  /** The "Time" column, read as minutes:seconds. */
  seconds: number | null;
  setType: SetType;
  /** The export's Set Type when it is not one the app knows, which makes the set a working set; null otherwise. */
  unknownSetType: string | null;
}

export interface LyftaSession {
  title: string;
  /**
   * The start time as the export writes it, e.g. "2024-03-08T07:15:00": a wall-clock time without a time zone, so it
   * is the same wherever the file is read. With the title it tells one Session from another.
   */
  sourceStartedAt: string;
  /** `sourceStartedAt` as a time on this device, in epoch milliseconds: what the app shows. */
  startedAt: number;
  /** Epoch milliseconds. */
  endedAt: number;
  /** In the order the sets were performed: row order. */
  rows: LyftaRow[];
}

export interface LyftaExport {
  /** Oldest first. */
  sessions: LyftaSession[];
  /** Rows left out for having no date or no Exercise name. */
  skippedRows: number;
}

const textOf = (cell: Cell) => {
  const text = cell === null ? "" : String(cell).trim();
  return text === "null" ? "" : text;
};

/** The number in a cell; null when it is empty, "null" or not a number. */
const numberOf = (cell: Cell) => {
  const text = textOf(cell);
  const number = text === "" ? Number.NaN : Number(text);
  return Number.isFinite(number) ? number : null;
};

const positive = (number: number | null) => (number !== null && number > 0 ? number : null);

const SECONDS_PER_DAY = 86400;

/**
 * The wall-clock time an Excel serial date (days since 30 December 1899, with the time as the fraction) holds, to the
 * second. The result carries it in its UTC fields.
 */
const wallClockOfSerial = (serial: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(serial * SECONDS_PER_DAY) * 1000);

/**
 * A wall-clock time read as one on this device, in epoch milliseconds. Not one to one: a time the clocks skipped lands
 * on a later one.
 */
function epochOfWallClock(wall: Date): number {
  return new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    wall.getUTCSeconds(),
  ).getTime();
}

/** "Time" holds minutes:seconds in an hours:minutes cell, so each stored minute of the day is a second. */
function secondsOfTime(fractionOfDay: number | null): number | null {
  if (fractionOfDay === null) return null;
  return positive(Math.round(fractionOfDay * 24 * 60));
}

function rowOf(cell: (column: Column) => Cell): LyftaRow {
  const reps = numberOf(cell("Reps"));
  const weight = numberOf(cell("Weight"));
  const distance = positive(numberOf(cell("Distance")));
  const setType = textOf(cell("Set Type"));
  return {
    exerciseName: textOf(cell("Exercise")),
    supersetId: textOf(cell("Superset id")) || null,
    weightKg: weight !== null && weight >= 0 ? kg(weight) : null,
    reps: reps !== null && Number.isInteger(reps) ? positive(reps) : null,
    distanceKm: distance === null ? null : km(distance),
    seconds: secondsOfTime(numberOf(cell("Time"))),
    setType: "working",
    unknownSetType: setType === "NORMAL_SET" ? null : setType,
  };
}

/**
 * The export's Sessions. Rows with the same start time, as the export writes it, and title are one Session. Throws a
 * RangeError, with a message for the user, for a file that is not a Lyfta export.
 */
export function parseLyftaExport(bytes: Uint8Array): LyftaExport {
  const [header = [], ...rows] = readFirstSheet(bytes);
  const names = header.map(textOf);
  const columns = new Map(COLUMNS.map((column) => [column, names.indexOf(column)]));
  const missing = COLUMNS.find((column) => columns.get(column) === -1);
  if (missing) throw new RangeError(`This is not a Lyfta export: it has no "${missing}" column.`);

  const sessions = new Map<string, LyftaSession>();
  let skippedRows = 0;
  for (const cells of rows) {
    if (cells.every((c) => textOf(c) === "")) continue;
    const cell = (column: Column) => cells[columns.get(column)!] ?? null;
    const date = positive(numberOf(cell("Date")));
    const row = rowOf(cell);
    if (date === null || row.exerciseName === "") {
      skippedRows++;
      continue;
    }
    const title = textOf(cell("Title"));
    const wall = wallClockOfSerial(date);
    const sourceStartedAt = wall.toISOString().slice(0, 19);
    const key = `${sourceStartedAt}\n${title}`;
    let session = sessions.get(key);
    if (!session) {
      const duration = Math.round((positive(numberOf(cell("Duration"))) ?? 0) * SECONDS_PER_DAY);
      const startedAt = epochOfWallClock(wall);
      session = { title, sourceStartedAt, startedAt, endedAt: startedAt + duration * 1000, rows: [] };
      sessions.set(key, session);
    }
    session.rows.push(row);
  }
  const oldestFirst = (a: LyftaSession, b: LyftaSession) => a.startedAt - b.startedAt || a.sourceStartedAt.localeCompare(b.sourceStartedAt);
  return { sessions: [...sessions.values()].sort(oldestFirst), skippedRows };
}
