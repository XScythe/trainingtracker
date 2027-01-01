import type { PreviousPerformance, PreviousSet, SessionExercise, SetLog, SetLogEntry } from "../../data/sessions";
import { carryLoad, isHardSet, isSameKind, setPrefill, storedSetOf, type LoadDone, type StoredSet } from "../../domain/progression";
import { setLogProblems, SIDES, type Side, type SetType } from "../../domain/set-log";
import { DEFAULT_SETS, measured } from "../../domain/set-prescription";
import { openSets, otherSide } from "../../domain/set-sequence";
import { distanceUnitFor, formatDistance, formatWeight, kg, km, type Kg, type WeightUnit } from "../../domain/units";
import type { SetComparison } from "../../domain/live-comparison";
import { amountText, loadAndAmountText, setLogEntryOf } from "../SetLogForm";
import { LOAD_SIGN, repsLeftText } from "../SetPrescriptionForm";

/** What the user changed on a set still to log; what they left alone keeps following the prefill. */
export interface RowDraft {
  load?: string | undefined;
  amount?: string | undefined;
  setType?: SetType;
  rir?: number | null;
  side?: Side | null;
  note?: string;
  /** A previous set tapped into the row: its exact load and amount, until typed over. */
  copied?: StoredSet;
}

/**
 * A row of a set table for as long as the Session screen is up: a set still to log, then the Set Log it became, in the same
 * place. What is typed and the side stay with the row, whatever happens to the rows around it.
 */
export interface TableRow {
  key: number;
  /** The Set Log it became; null while still to log. A deleted one keeps the row, unseen, for the undo. */
  logId: string | null;
  /** Added by hand: beside the sets the Set Prescription counts, whatever its Set Type. */
  added: boolean;
  /** The side it was made for, until the user chooses the other; null for an Exercise that is not unilateral. */
  side: Side | null;
  typed: RowDraft;
  /** More than the Set Prescription asks for now, but typed into, so it stays until taken away. */
  surplus?: boolean;
  /** One of the warm-ups the user is led through before the first Hard Set. */
  warmUp?: true;
  /** Taken away by hand from an Exercise without a Set Prescription, of which one less is then expected. Never drawn. */
  removed?: true;
}

/** A set still to log that takes a place among those planned or expected. */
const isPlannedToDo = (row: TableRow) => row.logId === null && !row.added && !row.removed && row.typed.setType !== "warm-up";

/** An Exercise's rows in the order they read; empty until something on the screen has changed. */
export type ExerciseDraft = readonly TableRow[];

export const NO_DRAFT: ExerciseDraft = [];

const sideOf = (row: TableRow) => row.typed.side ?? row.side;
const isTouched = (row: TableRow) => Object.keys(row.typed).length > 0;
const nextKey = (table: ExerciseDraft) => 1 + Math.max(0, ...table.map((row) => row.key));
const open = (key: number, side: Side | null, added: boolean): TableRow => ({ key, logId: null, added, side, typed: {} });

/**
 * The Hard Sets expected of an Exercise without a Set Prescription, each side counted: as many as last time, or the usual number the
 * first time, less those the user took away.
 */
export const setsExpected = (
  { unilateral }: Pick<SessionExercise, "unilateral">,
  { previous }: Pick<ExerciseHistory, "previous">,
  draft: ExerciseDraft,
): number => (previous?.sets.length || DEFAULT_SETS * (unilateral ? 2 : 1)) - draft.filter((row) => row.removed).length;

/** The side a row made after `table` takes: the other one than the side of the last row that reads. */
function sideAfter(table: ExerciseDraft, logs: readonly SetLog[]): Side {
  // A deleted Set Log's row does not read, and gives no side.
  const sides = table
    .filter((row) => !row.removed)
    .map((row) => (row.logId === null ? sideOf(row) : logs.find((log) => log.id === row.logId)?.side));
  const last = sides.findLast(Boolean);
  return last ? otherSide(last) : "left";
}

/**
 * The rows of a table drawn again: each Set Log's in its saved place, the rows still to log around them. Those of a
 * unilateral Exercise take turns from the left as the table reads, as far as each side has rows left.
 */
function inSavedPlaces(rows: readonly TableRow[], logs: readonly SetLog[]): ExerciseDraft {
  const placed = rows.filter((row) => row.logId === null);
  const sides = placed.flatMap((row) => row.side ?? []);
  // By place, so that each insertion leaves those before it where they are.
  for (const log of logs)
    placed.splice(
      log.place,
      0,
      rows.find((row) => row.logId === log.id)!,
    );
  let previous: Side | null = null;
  return placed.map((row) => {
    if (row.logId !== null || row.side === null) {
      previous = row.side ?? previous;
      return row;
    }
    const turn = sides.indexOf(previous ? otherSide(previous) : "left");
    const [side = row.side] = sides.splice(Math.max(0, turn), 1);
    previous = side;
    return { ...row, side };
  });
}

/**
 * The table's rows now: those of `draft` in their places; a row for each Set Log that is in none, before the first still
 * to log, or in its saved place when there is no draft; and as many rows still to log as the Set Prescription leaves (on
 * each side). Only a row nothing was typed into goes on its own, the last first; a row that is needed goes to the end.
 */
function tableRows(exercise: SessionExercise, expected: number, draft: ExerciseDraft): ExerciseDraft {
  const { setLogs, unilateral } = exercise;
  let key = nextKey(draft);
  const inRows = new Set(draft.map((row) => row.logId));
  const firstOpen = draft.findIndex((row) => row.logId === null);
  const at = firstOpen < 0 ? draft.length : firstOpen;
  const fresh = setLogs
    .filter((log) => !inRows.has(log.id))
    .map((log): TableRow => ({ key: key++, logId: log.id, added: false, side: log.side, typed: {} }));
  const rows = [...draft.slice(0, at), ...fresh, ...draft.slice(at)].map((row): TableRow => ({ ...row, surplus: false }));

  // The Set Prescription counts its own sets: those logged on rows added by hand are beside them.
  const beside = new Set(rows.filter((row) => row.added).map((row) => row.logId));
  const wanted = openSets({ ...exercise, setLogs: setLogs.filter((log) => !beside.has(log.id)) }, expected);
  // Without a Set Prescription a unilateral Exercise's sets are counted, whichever their sides.
  const bySide = exercise.prescription !== null;
  // A warm-up takes no place among the sets prescribed.
  const planned = rows.filter(isPlannedToDo);
  const gone = new Set<TableRow>();
  for (const row of [...planned.filter(isTouched), ...planned.filter((r) => !isTouched(r))]) {
    const place = bySide ? wanted.indexOf(sideOf(row)) : wanted.length > 0 ? 0 : -1;
    if (place >= 0) wanted.splice(place, 1);
    else if (isTouched(row)) row.surplus = true;
    else gone.add(row);
  }
  const kept = rows.filter((row) => !gone.has(row));
  for (const side of wanted) kept.push(open(key++, unilateral && !bySide ? sideAfter(kept, setLogs) : side, false));
  return draft.length === 0 ? inSavedPlaces(kept, setLogs) : kept;
}

/** `changes` typed into the row. */
export const typeInto = (table: ExerciseDraft, key: number, changes: RowDraft): ExerciseDraft =>
  table.map((row) => (row.key === key ? { ...row, typed: { ...row.typed, ...changes } } : row));

/** A set added by hand, at the end. */
export const addRow = (table: ExerciseDraft, exercise: SessionExercise): ExerciseDraft => [
  ...table,
  open(nextKey(table), exercise.unilateral ? sideAfter(table, exercise.setLogs) : null, true),
];

/** The warm-ups `steps` to be done one by one, each on both sides of a unilateral Exercise, before the first set still to log. */
export function addWarmUps(
  table: ExerciseDraft,
  { unilateral }: Pick<SessionExercise, "unilateral">,
  steps: readonly { loadKg: Kg; reps: number }[],
): ExerciseDraft {
  let key = nextKey(table);
  const rows = steps.flatMap(({ loadKg, reps }) =>
    (unilateral ? SIDES : [null]).map((side): TableRow => ({
      ...open(key++, side, true),
      typed: { setType: "warm-up", copied: { loadKg, ...measured("reps", { amount: reps }) } },
      warmUp: true,
    })),
  );
  const firstOpen = table.findIndex((row) => row.logId === null);
  return firstOpen < 0 ? [...table, ...rows] : [...table.slice(0, firstOpen), ...rows, ...table.slice(firstOpen)];
}

const isWarmUpToDo = (row: TableRow) => row.warmUp === true && row.logId === null;
/** Whether the user is being led through warm-ups. */
export const hasWarmUpToDo = (table: ExerciseDraft): boolean => table.some(isWarmUpToDo);
/** The table without the warm-ups still to do. */
export const withoutWarmUps = (table: ExerciseDraft): ExerciseDraft => table.filter((row) => !isWarmUpToDo(row));

export const removeRow = (table: ExerciseDraft, key: number): ExerciseDraft => table.filter((row) => row.key !== key);
/** The table expecting one set less, for an Exercise without a Set Prescription to say how many. */
export const withoutExpected = (table: ExerciseDraft, key: number): ExerciseDraft =>
  table.map((row) => (row.key === key ? { ...open(key, row.side, false), removed: true } : row));
/** The table without the sets added by hand that are still to log. */
export const withoutAdded = (table: ExerciseDraft): ExerciseDraft => table.filter((row) => row.logId !== null || !row.added || row.warmUp);

/** The row, now the Set Log `logId`. */
export const loggedAs = (table: ExerciseDraft, key: number, logId: string): ExerciseDraft =>
  table.map((row) => (row.key === key ? { ...row, logId, typed: {} } : row));

/** The row that became the Set Log `logId`, to log again with `typed` in it; the same table when no row did. */
export const reopened = (table: ExerciseDraft, logId: string, typed: RowDraft): ExerciseDraft =>
  table.map((row) => (row.logId === logId ? { ...row, logId: null, typed } : row));

/** The Set Logs saved elsewhere than where the table shows them, with where that is. */
export const movedSets = (rows: readonly (LoggedRow | OpenRow)[]) =>
  rows.flatMap((row) => (row.kind === "logged" && row.log.place !== row.number - 1 ? [{ id: row.log.id, place: row.number - 1 }] : []));

/**
 * Whether a set the user added leaves one to log: the added one, or, when it was logged first, a prescribed one. Without a Set
 * Prescription there is always one more in the table, which says nothing.
 */
export const hasAddedToLog = ({ prescription }: Pick<SessionExercise, "prescription">, draft: ExerciseDraft): boolean =>
  prescription === null
    ? draft.some((row) => row.added && row.logId === null && !row.warmUp)
    : draft.some((row) => row.added) && draft.some((row) => row.logId === null);

/** What history says of a Session Exercise: its last performance. */
export interface ExerciseHistory {
  previous: PreviousPerformance | null;
}

interface Row {
  /** Its place in the table, from 1, warm-ups included. */
  number: number;
  /** What the set column shows: the Set Type's letter, or the Hard Set's number, and the side of a unilateral Exercise. */
  label: string;
  /** Last Session's Hard Set at the same position among Hard Sets, of its side for a unilateral Exercise; none for a warm-up. */
  previous: PreviousSet | undefined;
}

export interface LoggedRow extends Row {
  kind: "logged";
  log: SessionExercise["setLogs"][number];
}

export interface OpenRow extends Row {
  kind: "open";
  /** The `TableRow` it is. */
  key: number;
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
  /** Beside the sets planned: added by hand, or one too many. */
  extra: boolean;
  /** Whether it can be taken away: any but the last one planned, whose Exercise is skipped instead. */
  removable: boolean;
  /** One of the warm-ups the user is led through. */
  warmUp: boolean;
}

const TYPE_LETTER: Partial<Record<SetType, string>> = { "warm-up": "W", drop: "D", failure: "F" };
const SIDE_LETTER: Record<Side, string> = { left: "L", right: "R" };

/** The set column: a Hard Set is numbered, on its own side for a unilateral Exercise. */
function labelOf(setType: SetType, side: Side | null, before: readonly { setType: SetType; side: Side | null }[]): string {
  const number = 1 + before.filter((s) => isHardSet(s) && s.side === side).length;
  const label = TYPE_LETTER[setType] ?? String(number);
  return side ? `${label} ${SIDE_LETTER[side]}` : label;
}

/** A previous set in full, as recorded, under the Load Type it was performed with, e.g. "60 kg × 8 reps · 2 reps left". */
export function previousText(previous: PreviousSet, unit: WeightUnit): string {
  const parts = [loadAndAmountText(previous, previous.loadType, unit)];
  if (previous.side !== null) parts.push(previous.side);
  if (previous.setType !== "working") parts.push(previous.setType);
  if (previous.rir !== null) parts.push(repsLeftText(previous.rir));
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

/**
 * What a set did more or less than its previous one: short, for under the PREVIOUS column ("+1 rep", "−2.5 kg", "same", or
 * "+2.5 · −3" when both load and reps changed), and in words, which say which way it went when that is not plain.
 */
export function comparisonTexts(comparison: SetComparison, unit: WeightUnit): { short: string; spoken: string } {
  const { loadKg, verdict } = comparison;
  const signed = (value: number, text: string) => `${value > 0 ? "+" : "−"}${text}`;
  const load = loadKg === 0 ? null : signed(loadKg, formatWeight(kg(Math.abs(loadKg)), unit));
  const size = Math.abs(comparison.amount);
  const counted =
    comparison.measure === "km"
      ? formatDistance(km(size), unit)
      : comparison.measure === "seconds"
        ? `${size} s`
        : `${size} ${size === 1 ? "rep" : "reps"}`;
  const amount = comparison.amount === 0 ? null : signed(comparison.amount, counted);
  if (load === null) return amount === null ? { short: "same", spoken: "the same" } : { short: amount, spoken: amount };
  if (amount === null) return { short: `${load} ${unit}`, spoken: `${load} ${unit}` };
  const shortAmount = comparison.measure === "reps" ? signed(comparison.amount, String(size)) : amount;
  return { short: `${load} · ${shortAmount}`, spoken: `${load} ${unit}, ${amount}, ${verdict} overall` };
}

/** The Hard Set just logged, on `side` when one was: what a set with nothing else to start from repeats. */
function justLogged(logs: readonly SetLog[], side: Side | null): SetLog | null {
  // By the time each was recorded: the table's order, which `logs` is in, is not the order of logging.
  const hard = logs.filter(isHardSet).sort((a, b) => a.recordedAt - b.recordedAt);
  return hard.findLast((l) => l.side === side) ?? hard.at(-1) ?? null;
}

/**
 * The rows of a Session Exercise's set table, as they read: each Set Log, and each set still to log filled from the
 * previous set at its position, else from the set just logged; a load changed in a set before it is changed in a set filled
 * from history too, where it was the same. `table` is `draft` brought up to date, which a change to the table starts from. `typedLogs` are the Set Logs as they read while one is being edited,
 * which is what the set just logged is taken from.
 */
export function setRows(
  exercise: SessionExercise,
  { previous }: ExerciseHistory,
  draft: ExerciseDraft,
  unit: WeightUnit,
  typedLogs: readonly SetLog[] = exercise.setLogs,
): { table: ExerciseDraft; rows: (LoggedRow | OpenRow)[] } {
  const { loadType, measure, unilateral } = exercise;
  const lastTime = previous?.sets ?? [];
  const table = tableRows(exercise, setsExpected(exercise, { previous }, draft), draft);
  const canPlanLess = exercise.prescription ? exercise.prescription.sets > 1 : table.filter(isPlannedToDo).length > 1;
  const logs = new Map(exercise.setLogs.map((log) => [log.id, log]));
  const before: { setType: SetType; side: Side | null }[] = [];
  const done: LoadDone[] = [];
  const place = (setType: SetType, side: Side | null) => {
    // Each side of a unilateral Exercise has its own positions; a set from before sides were recorded stands for both.
    const onSide = (s: { side: Side | null }) => !unilateral || s.side === null || s.side === side;
    const position = before.filter((s) => isHardSet(s) && onSide(s)).length;
    const row: Row = {
      number: before.length + 1,
      label: labelOf(setType, side, before),
      previous: isHardSet({ setType }) ? lastTime.filter(onSide)[position] : undefined,
    };
    before.push({ setType, side });
    return row;
  };

  /** What the row starts from by history alone: nothing where last time had no set of its kind at its position. */
  const fromHistory = (row: Row) => setPrefill({ previous: row.previous ?? null, justLogged: null, loadType, measure });

  const rows = table.flatMap((tableRow): (LoggedRow | OpenRow)[] => {
    const { key, logId, added, typed, surplus = false } = tableRow;
    if (tableRow.removed) return [];
    if (logId !== null) {
      const log = logs.get(logId);
      if (!log) return [];
      const row = place(log.setType, log.side);
      const planned = fromHistory(row);
      // A drop set is lighter by what it is, and says nothing of the sets after it.
      if (planned && isHardSet(log) && log.setType !== "drop")
        done.push({ prefilledKg: planned.loadKg, loadKg: typedLogs.find(({ id }) => id === logId)!.loadKg });
      return [{ ...row, kind: "logged", log }];
    }
    const setType = typed.setType ?? "working";
    const side = unilateral ? (sideOf(tableRow) ?? "left") : null;
    const row = place(setType, side);
    // The set just logged is done with the load it was done with, so only history has one to change.
    const prefill =
      carryLoad(fromHistory(row), done) ?? setPrefill({ previous: null, justLogged: justLogged(typedLogs, side), loadType, measure });
    const source = typed.copied ?? prefill;
    const counted = source && storedSetOf(source);
    const load = typed.load ?? (source?.loadKg == null ? "" : formatWeight(source.loadKg, unit));
    const amount = typed.amount ?? (counted ? amountText(counted, unit) : "");
    const rir = typed.rir ?? null;
    const note = typed.note ?? "";
    const read = setLogEntryOf({ load, amount, setType, rir, side }, loadType, measure, unit, source?.loadKg ?? null, unilateral);
    // An untouched amount records what it was filled from, not its rounded display.
    const filled = typed.amount === undefined && counted ? measured(counted.measure, { amount: counted.amount }) : null;
    const entry = { ...read, ...filled, note };
    const problems = setLogProblems({ ...entry, side: entry.side ?? null }, loadType, unilateral, distanceUnitFor(unit));
    const extra = added || surplus || setType === "warm-up";
    const removable = extra || canPlanLess;
    return [
      {
        ...row,
        kind: "open",
        key,
        side,
        setType,
        rir,
        note,
        load,
        amount,
        entry,
        problems,
        extra,
        removable,
        warmUp: tableRow.warmUp === true,
      },
    ];
  });
  return { table, rows };
}

/** The warm-ups the user is still to be led through, a step once for both sides. */
export const warmUpsToDo = (rows: readonly (LoggedRow | OpenRow)[]) =>
  rows
    .flatMap((row) => (row.kind === "open" && row.warmUp ? [{ loadKg: row.entry.loadKg ?? kg(0), reps: row.entry.amount }] : []))
    .filter((step, i, steps) => step.loadKg !== steps[i - 1]?.loadKg);
