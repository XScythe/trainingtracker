import type { PreviousPerformance, PreviousSet, SessionExercise, SetLog, SetLogEntry } from "../../data/sessions";
import { isHardSet, isSameKind, setPrefill, type ProgressionSuggestion } from "../../domain/progression";
import { setLogProblems, type Side, type SetType } from "../../domain/set-log";
import { measured } from "../../domain/set-prescription";
import { openSets } from "../../domain/set-sequence";
import { distanceUnitFor, formatDistance, formatWeight, type Kg, type WeightUnit } from "../../domain/units";
import { amountText, loadAndAmountText, setLogEntryOf } from "../SetLogForm";
import { LOAD_SIGN } from "../SetPrescriptionForm";

/** What the user changed on a set still to log; what they left alone keeps following the prefill. */
export interface RowDraft {
  load?: string | undefined;
  amount?: string | undefined;
  setType?: SetType;
  rir?: number | null;
  side?: Side | null;
  note?: string;
  /** A previous set tapped into the row: its exact load and amount, until typed over. */
  copied?: { loadKg: Kg | null; amount: number };
}

/** An Exercise's sets still to log, as changed: by their place among the open rows, and how many rows were added. */
export interface ExerciseDraft {
  rows: readonly (RowDraft | undefined)[];
  added: number;
}

export const NO_DRAFT: ExerciseDraft = { rows: [], added: 0 };

/** The open rows' changes without those of one row; the rows after it move up. */
export const withoutRow = (rows: ExerciseDraft["rows"], openIndex: number): ExerciseDraft["rows"] => [
  ...rows.slice(0, openIndex),
  ...rows.slice(openIndex + 1),
];

/** What history says of a Session Exercise: its last performance, and what to aim for now. */
export interface ExerciseHistory {
  previous: PreviousPerformance | null;
  suggestion: ProgressionSuggestion | null;
}

interface Row {
  /** Its place in the table, from 1, warm-ups included. */
  number: number;
  /** What the set column shows: the Set Type's letter, or the Hard Set's number, and the side of a unilateral Exercise. */
  label: string;
  /** Last Session's Hard Set at the same position among Hard Sets; none for a warm-up. */
  previous: PreviousSet | undefined;
}

export interface LoggedRow extends Row {
  kind: "logged";
  log: SessionExercise["setLogs"][number];
}

export interface OpenRow extends Row {
  kind: "open";
  openIndex: number;
  side: Side | null;
  setType: SetType;
  rir: number | null;
  note: string;
  /** The load and amount fields as they read now. */
  load: string;
  amount: string;
  /** The Set Log the row stands for, and why it cannot be logged yet. */
  entry: SetLogEntry;
  problems: string[];
  /** Added by hand, so it can be taken away again. */
  removable: boolean;
}

const TYPE_LETTER: Partial<Record<SetType, string>> = { "warm-up": "W", drop: "D", failure: "F" };
const SIDE_LETTER: Record<Side, string> = { left: "L", right: "R" };

/** The set column: a Hard Set is numbered, on its own side for a unilateral Exercise. */
function labelOf(setType: SetType, side: Side | null, before: readonly { setType: SetType; side: Side | null }[]): string {
  const number = 1 + before.filter((s) => isHardSet(s) && s.side === side).length;
  const label = TYPE_LETTER[setType] ?? String(number);
  return side ? `${label} ${SIDE_LETTER[side]}` : label;
}

/** A previous set in full, as recorded, under the Load Type it was performed with, e.g. "60 kg × 8 reps · RIR 2". */
export function previousText(previous: PreviousSet, unit: WeightUnit): string {
  const parts = [loadAndAmountText(previous, previous.loadType, unit)];
  if (previous.side !== null) parts.push(previous.side);
  if (previous.setType !== "working") parts.push(previous.setType);
  if (previous.rir !== null) parts.push(`RIR ${previous.rir}`);
  return parts.join(" · ");
}

/**
 * The PREVIOUS column: short under columns that say what the numbers are, e.g. "60 × 8"; with its units when it was measured
 * another way than the Exercise's sets are now.
 */
export function previousCell(previous: PreviousSet, exercise: SessionExercise, unit: WeightUnit): string {
  if (!isSameKind(previous, exercise)) return loadAndAmountText(previous, previous.loadType, unit);
  const { loadKg, amount, measure, loadType, side } = previous;
  const amountOf = measure === "km" ? formatDistance(amount, unit) : measure === "seconds" ? `${amount} s` : String(amount);
  const shown =
    loadKg === null
      ? measure === "reps"
        ? `${amount} reps`
        : amountOf
      : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(loadKg, unit)} × ${amountOf}`;
  return side ? `${shown} ${SIDE_LETTER[side]}` : shown;
}

/** The Hard Set just logged, on `side` when one was: what a set with nothing else to start from repeats. */
function justLogged(logs: readonly SetLog[], side: Side | null): SetLog | null {
  const hard = logs.filter(isHardSet);
  return hard.findLast((l) => l.side === side) ?? hard.at(-1) ?? null;
}

/**
 * The rows of a Session Exercise's set table: its Set Logs, then the sets still to log, each filled from the Progression
 * Suggestion, else the previous set at its position, else the set just logged.
 */
export function setRows(
  exercise: SessionExercise,
  { previous, suggestion }: ExerciseHistory,
  draft: ExerciseDraft,
  unit: WeightUnit,
): { logged: LoggedRow[]; open: OpenRow[] } {
  const { loadType, measure, unilateral } = exercise;
  const lastTime = previous?.sets ?? [];
  const before: { setType: SetType; side: Side | null }[] = [];
  const place = (setType: SetType, side: Side | null) => {
    const position = before.filter(isHardSet).length;
    const row: Row = {
      number: before.length + 1,
      label: labelOf(setType, side, before),
      previous: isHardSet({ setType }) ? lastTime[position] : undefined,
    };
    before.push({ setType, side });
    return row;
  };

  const logged = exercise.setLogs.map((log): LoggedRow => ({ ...place(log.setType, log.side), kind: "logged", log }));

  // A warm-up takes no place among the sets prescribed, so each one adds a row.
  const sides = openSets(exercise, lastTime.length, draft.added);
  const open: OpenRow[] = [];
  let hard = 0;
  for (let i = 0; hard < sides.length || draft.rows[i]?.setType === "warm-up"; i++) {
    const typed = draft.rows[i] ?? {};
    const setType = typed.setType ?? "working";
    const side = unilateral ? (typed.side ?? sides[hard] ?? "left") : null;
    if (setType !== "warm-up") hard++;
    const row = place(setType, side);
    const prefill = setPrefill({
      suggestion,
      previous: row.previous ?? null,
      justLogged: justLogged(exercise.setLogs, side),
      loadType,
      measure,
    });
    const source = typed.copied ?? prefill;
    const load = typed.load ?? (source?.loadKg == null ? "" : formatWeight(source.loadKg, unit));
    const counted = source && measured(measure, { amount: source.amount });
    const amount = typed.amount ?? (counted ? amountText(counted, unit) : "");
    const rir = typed.rir ?? null;
    const note = typed.note ?? "";
    const read = setLogEntryOf({ load, amount, setType, rir, side }, loadType, measure, unit, source?.loadKg ?? null, unilateral);
    // An untouched amount records what it was filled from, not its rounded display.
    const entry = { ...read, ...(typed.amount === undefined ? counted : null), note };
    const problems = setLogProblems({ ...entry, side: entry.side ?? null }, loadType, unilateral, distanceUnitFor(unit));
    open.push({ ...row, kind: "open", openIndex: i, side, setType, rir, note, load, amount, entry, problems, removable: false });
  }
  for (const row of open.slice(open.length - draft.added)) row.removable = draft.added > 0;
  return { logged, open };
}
