import type { LoadType } from "./exercise-enrichment";
import type { SetLogInput } from "./set-log";
import { distanceUnitFor, kgToDisplay, kmToDisplay, type WeightUnit } from "./units";

/** The Session facts the CSV reads; a data-layer Session fits. */
export interface CsvSession {
  /** The Workout Template's name when the Session started, or "Freestyle". */
  title: string;
  /** Null for a freestyle Session. */
  workoutTemplateId: string | null;
  /** Epoch milliseconds. */
  startedAt: number;
  exercises: readonly {
    exerciseId: string;
    /** The Exercise's current name; null if it no longer exists. */
    exerciseName: string | null;
    /** The Load Type the Set Logs were recorded under, which may not be the Exercise's now. */
    loadType: LoadType;
    /** `recordedAt` is in epoch milliseconds. */
    setLogs: readonly (SetLogInput & { recordedAt: number; note?: string | null })[];
  }[];
}

/** Which load column a Load Type's `loadKg` belongs in: added load and assistance are not loads to sum with the rest. */
const LOAD_COLUMN: Record<LoadType, "load" | "added" | "assistance"> = {
  external: "load",
  time: "load",
  distance: "load",
  bodyweight: "added",
  assisted: "assistance",
};

const rounded = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

const two = (n: number) => String(n).padStart(2, "0");

/** The date, as 2026-03-02, in the phone's time zone. */
const dateOf = (when: Date) => `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`;

const field = (value: string | number | null) => {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/**
 * Every Set Log as CSV for a spreadsheet: one row each, Sessions oldest first, dates and times in the phone's time zone,
 * loads in the user's unit and distances in the unit that goes with it. A row is dated by when its Set Log was recorded,
 * which may be after the day its Session started. Each row reads as it was logged: under its Load Type then, with the
 * amount in the column of its own measure.
 */
export function setLogsCsv(sessions: readonly CsvSession[], unit: WeightUnit): string {
  const header = [
    "Date",
    "Session start",
    "Session",
    "Workout Template",
    "Exercise",
    "Set",
    "Set Type",
    "Load Type",
    "Side",
    `Load (${unit})`,
    `Added load (${unit})`,
    `Assistance (${unit})`,
    "Reps",
    "Seconds",
    `Distance (${distanceUnitFor(unit)})`,
    "RIR",
    "Note",
  ];
  const rows = [...sessions]
    .sort((a, b) => a.startedAt - b.startedAt)
    .flatMap((session) => {
      const started = new Date(session.startedAt);
      const start = `${dateOf(started)} ${two(started.getHours())}:${two(started.getMinutes())}`;
      return session.exercises.flatMap((exercise) =>
        exercise.setLogs.map((log, index) => {
          const load = log.loadKg === null ? null : rounded(kgToDisplay(log.loadKg, unit), 2);
          const column = LOAD_COLUMN[exercise.loadType];
          return [
            dateOf(new Date(log.recordedAt)),
            start,
            session.title,
            session.workoutTemplateId === null ? null : session.title,
            exercise.exerciseName ?? exercise.exerciseId,
            index + 1,
            log.setType,
            exercise.loadType,
            log.side,
            column === "load" ? load : null,
            column === "added" ? load : null,
            column === "assistance" ? load : null,
            log.measure === "reps" ? log.amount : null,
            log.measure === "seconds" ? log.amount : null,
            log.measure === "km" ? rounded(kmToDisplay(log.amount, unit), 3) : null,
            log.rir,
            log.note ?? null,
          ];
        }),
      );
    });
  return [header, ...rows].map((row) => `${row.map(field).join(",")}\r\n`).join("");
}
