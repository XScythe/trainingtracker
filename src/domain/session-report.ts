import type { LoadType } from "./exercise-enrichment";
import type { SetLogInput, SetType } from "./set-log";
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

/** Whether a Set Type makes its Set Log a Hard Set, the unit of training volume: every Set Type but a warm-up. */
export function isHardSet(setType: SetType): boolean {
  return setType !== "warm-up";
}

const hardSetsOf = (logs: readonly ReportSetLog[]) => logs.filter((l) => isHardSet(l.setType));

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
  /** Reps, seconds or km totalled over the Hard Sets. Only when both Load Types count the same measure. */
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
 * The Session Report: duration, Hard Sets and volume, with a comparison against the previous Session.
 * Personal Records and Insights join it in later analytics tickets, as further fields beside these.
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

/** Totals over distances in floating point differ in the last bits (0.1 + 0.2); twelve significant digits is far below any distance logged. */
const clean = (total: number) => Number(total.toPrecision(12));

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
  return loadType === "assisted" ? Math.min(...loads) : Math.max(...loads);
};

const amountOf = (logs: readonly ReportSetLog[]) => clean(hardSetsOf(logs).reduce((total, l) => total + l.amount, 0));

function comparisonOf(now: Occurrences, previous: readonly Occurrences[]): ExerciseComparison | null {
  const past = previous.filter((p) => p.exerciseId === now.exerciseId && hardSetCount(p.setLogs) > 0);
  if (hardSetCount(now.setLogs) === 0 || past.length === 0) return null;
  const sameMeasure = past.filter((p) => measureFor(p.loadType) === measureFor(now.loadType));
  const sameLoadType = past.find((p) => p.loadType === now.loadType);
  const recordsLoad = (logs: readonly ReportSetLog[]) => hardSetsOf(logs).some((l) => l.loadKg !== null);
  const hasLoad =
    sameLoadType !== undefined &&
    now.loadType !== "distance" &&
    (now.loadType !== "time" || recordsLoad(now.setLogs) || recordsLoad(sameLoadType.setLogs));
  const load = hasLoad
    ? compared(loadOf(now.setLogs, now.loadType), loadOf(sameLoadType.setLogs, now.loadType), now.loadType === "assisted")
    : null;
  const amount = sameMeasure.length > 0 ? compared(amountOf(now.setLogs), amountOf(sameMeasure.flatMap((p) => p.setLogs))) : null;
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
  const exercises = occurrencesOf(session).map((e): ExerciseReport => ({
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    loadType: e.loadType,
    hardSets: hardSetCount(e.setLogs),
    volumeKg: volumeKg(e.setLogs, e.loadType, bodyWeightKg),
    comparison: comparisonOf(e, before),
  }));
  return {
    durationMs: session.endedAt === null ? null : session.endedAt - session.startedAt,
    hardSets: exercises.reduce((n, e) => n + e.hardSets, 0),
    volumeKg: exercises.reduce((n, e) => n + e.volumeKg, 0),
    comparesWithPrevious: previous !== null,
    exercises,
  };
}
