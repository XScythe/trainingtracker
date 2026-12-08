import type { LoadType } from "./exercise-enrichment";
import { isHardSet } from "./progression";
import type { SetLogInput } from "./set-log";
import { measureFor } from "./set-prescription";

/** The Set Log facts a Session Report reads; a data-layer Set Log fits. */
export type ReportSetLog = Pick<SetLogInput, "setType" | "measure" | "amount" | "loadKg">;

export interface ReportExercise {
  exerciseId: string;
  /** The Exercise's current name; null if it no longer exists. */
  exerciseName: string | null;
  loadType: LoadType;
  setLogs: readonly ReportSetLog[];
}

/** The Session facts a Session Report reads; a data-layer Session fits. */
export interface ReportSession {
  workoutTemplateId: string | null;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds; null while unfinished. */
  endedAt: number | null;
  exercises: readonly ReportExercise[];
}

const hardSetsOf = (logs: readonly ReportSetLog[]) => logs.filter(isHardSet);

export function hardSetCount(logs: readonly ReportSetLog[]): number {
  return hardSetsOf(logs).length;
}

/**
 * The load × reps of one set, in kg. An external-weight set moves its load; a bodyweight set the body
 * weight plus any added load, and an assisted set the body weight less the assistance (never below 0).
 * Without a known body weight only a bodyweight set's added load counts, and an assisted set counts
 * nothing. Holds and distances are not load × reps and count nothing.
 */
export function setVolumeKg(log: ReportSetLog, loadType: LoadType, bodyWeightKg: number | null): number {
  if (log.measure !== "reps") return 0;
  const load = log.loadKg ?? 0;
  switch (loadType) {
    case "external":
      return load * log.amount;
    case "bodyweight":
      return (bodyWeightKg === null ? load : bodyWeightKg + load) * log.amount;
    case "assisted":
      return bodyWeightKg === null ? 0 : Math.max(0, bodyWeightKg - load) * log.amount;
    case "time":
    case "distance":
      return 0;
  }
}

/** The volume of an Exercise's Hard Sets in kg; unilateral sides are separate Set Logs, so both are summed. */
export function volumeKg(logs: readonly ReportSetLog[], loadType: LoadType, bodyWeightKg: number | null): number {
  return hardSetsOf(logs).reduce((total, log) => total + setVolumeKg(log, loadType, bodyWeightKg), 0);
}

export type Verdict = "better" | "worse" | "same";

/**
 * An Exercise now against the previous Session of the same Workout Template, over their Hard Sets. Each
 * part is there only when the two Sessions measured the same thing: an Exercise whose Load Type changed
 * in between is not called better or worse than a different measure or a differently meant load.
 */
export interface ExerciseComparison {
  /**
   * The heaviest Hard Set's load in kg (the least assistance for an assisted Exercise). Only for the same
   * Load Type with a load: not a distance, and a hold only when either Session recorded a load for it.
   */
  load: { kg: number; previousKg: number; verdict: Verdict } | null;
  /**
   * Reps, seconds or km totalled over the Hard Sets, against the previous Hard Sets of the same Load Type. When there are none,
   * against those of every Load Type counting the same measure, unless another row of this Exercise counts it too: a previous
   * set is never counted in two rows.
   */
  amount: { total: number; previous: number; verdict: Verdict } | null;
}

/** One row of the report: an Exercise with its occurrences in the Session together, split only by Load Type. */
export interface ExerciseReport {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  hardSets: number;
  volumeKg: number;
  /** Null when there is no previous Session, it had no Hard Set of this Exercise, or it measured nothing comparable. */
  comparison: ExerciseComparison | null;
}

/**
 * The Session Report: duration, Hard Sets and volume, with a comparison against the previous Session. The screen puts the
 * Personal Records the Session set (`personal-records`) beside these; Insights join in a later ticket.
 */
export interface SessionReport {
  /** Milliseconds from start to end; null while unfinished. */
  durationMs: number | null;
  hardSets: number;
  volumeKg: number;
  /** False for the first Session of its Workout Template, and for a freestyle Session. */
  comparesWithPrevious: boolean;
  exercises: ExerciseReport[];
}

/** An Exercise's occurrences in one Session with one Load Type, their Set Logs together. */
interface Occurrences {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  setLogs: ReportSetLog[];
}

/** The Exercise's occurrences grouped by Exercise and Load Type, in the order each first appears. */
function occurrencesOf(session: ReportSession): Occurrences[] {
  const groups = new Map<string, Occurrences>();
  for (const e of session.exercises) {
    const key = JSON.stringify([e.exerciseId, e.loadType]);
    const group = groups.get(key) ?? { exerciseId: e.exerciseId, exerciseName: e.exerciseName, loadType: e.loadType, setLogs: [] };
    group.setLogs.push(...e.setLogs);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Floating point leaves equal distances and loads differing in the last bits (0.1 + 0.2 is not 0.3); twelve significant digits is
 * far below any distance or load logged.
 */
const clean = (value: number) => Number(value.toPrecision(12));

const verdict = (now: number, before: number, lowerIsBetter = false): Verdict => {
  if (now === before) return "same";
  return now > before !== lowerIsBetter ? "better" : "worse";
};

const compared = (now: number, previous: number, lowerIsBetter = false) => ({
  now,
  previous,
  verdict: verdict(now, previous, lowerIsBetter),
});

const loadOf = (logs: readonly ReportSetLog[], loadType: LoadType) => {
  const loads = hardSetsOf(logs).map((l) => l.loadKg ?? 0);
  return clean(loadType === "assisted" ? Math.min(...loads) : Math.max(...loads));
};

const amountOf = (logs: readonly ReportSetLog[]) => clean(hardSetsOf(logs).reduce((total, l) => total + l.amount, 0));

/** `current` and `previous` are every row of the two Sessions; `now` is one of `current`. */
function comparisonOf(now: Occurrences, current: readonly Occurrences[], previous: readonly Occurrences[]): ExerciseComparison | null {
  const performed = (rows: readonly Occurrences[]) => rows.filter((r) => r.exerciseId === now.exerciseId && hardSetCount(r.setLogs) > 0);
  const past = performed(previous);
  if (hardSetCount(now.setLogs) === 0 || past.length === 0) return null;
  const sameMeasure = (r: Occurrences) => measureFor(r.loadType) === measureFor(now.loadType);
  const sameLoadType = past.find((p) => p.loadType === now.loadType);
  const onlyRowOfItsMeasure = performed(current).filter(sameMeasure).length === 1;
  const amountPast = sameLoadType ? [sameLoadType] : onlyRowOfItsMeasure ? past.filter(sameMeasure) : [];
  const recordsLoad = (logs: readonly ReportSetLog[]) => hardSetsOf(logs).some((l) => l.loadKg !== null);
  const hasLoad =
    sameLoadType !== undefined &&
    now.loadType !== "distance" &&
    (now.loadType !== "time" || recordsLoad(now.setLogs) || recordsLoad(sameLoadType.setLogs));
  const load = hasLoad
    ? compared(loadOf(now.setLogs, now.loadType), loadOf(sameLoadType.setLogs, now.loadType), now.loadType === "assisted")
    : null;
  const amount = amountPast.length > 0 ? compared(amountOf(now.setLogs), amountOf(amountPast.flatMap((p) => p.setLogs))) : null;
  return load || amount
    ? {
        load: load && { kg: load.now, previousKg: load.previous, verdict: load.verdict },
        amount: amount && { total: amount.now, previous: amount.previous, verdict: amount.verdict },
      }
    : null;
}

/**
 * `previous` is the Session before it from the same Workout Template, or null for the first.
 * `bodyWeightKg` is the body weight around the Session when known, for bodyweight and assisted volume.
 */
export function sessionReport(session: ReportSession, previous: ReportSession | null, bodyWeightKg: number | null): SessionReport {
  const before = previous ? occurrencesOf(previous) : [];
  const rows = occurrencesOf(session);
  const exercises = rows.map((e): ExerciseReport => ({
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    loadType: e.loadType,
    hardSets: hardSetCount(e.setLogs),
    volumeKg: volumeKg(e.setLogs, e.loadType, bodyWeightKg),
    comparison: comparisonOf(e, rows, before),
  }));
  return {
    durationMs: session.endedAt === null ? null : session.endedAt - session.startedAt,
    hardSets: exercises.reduce((n, e) => n + e.hardSets, 0),
    volumeKg: exercises.reduce((n, e) => n + e.volumeKg, 0),
    comparesWithPrevious: previous !== null,
    exercises,
  };
}
