import type { LoadType } from "./exercise-enrichment";
import { movedBodyWeightKg } from "./body-weight-share";
import { isHardSet } from "./progression";
import type { SetLogInput } from "./set-log";
import { measured, measureFor, type Measured } from "./set-prescription";
import { kg, type Kg } from "./units";

/** The Set Log facts a Session Report reads; a data-layer Set Log fits. */
export type ReportSetLog = Pick<SetLogInput, "setType" | "loadKg"> & Measured<"amount">;

export interface ReportExercise {
  exerciseId: string;
  /** The Exercise's current name; null if it no longer exists. */
  exerciseName: string | null;
  loadType: LoadType;
  /** The part of the body weight a rep moves; all of it where this is left out. */
  bodyWeightShare?: number;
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
 * weight plus any added load, and an assisted set the body weight less the assistance (never below 0); `bodyWeightKg` is the part
 * of it that the Exercise moves (`movedBodyWeightKg`).
 * Without a known body weight only a bodyweight set's added load counts, and an assisted set counts
 * nothing. Holds and distances are not load × reps and count nothing.
 */
export function setVolumeKg(log: ReportSetLog, loadType: LoadType, bodyWeightKg: Kg | null): Kg {
  if (log.measure !== "reps") return kg(0);
  const load = log.loadKg ?? 0;
  switch (loadType) {
    case "external":
      return kg(load * log.amount);
    case "bodyweight":
      return kg((bodyWeightKg === null ? load : bodyWeightKg + load) * log.amount);
    case "assisted":
      return kg(bodyWeightKg === null ? 0 : Math.max(0, bodyWeightKg - load) * log.amount);
    case "time":
    case "distance":
      return kg(0);
  }
}

/** The volume of an Exercise's Hard Sets in kg; unilateral sides are separate Set Logs, so both are summed. */
export function volumeKg(logs: readonly ReportSetLog[], loadType: LoadType, bodyWeightKg: Kg | null): Kg {
  return kg(hardSetsOf(logs).reduce((total, log) => total + setVolumeKg(log, loadType, bodyWeightKg), 0));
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
  load: { kg: Kg; previousKg: Kg; verdict: Verdict } | null;
  /**
   * Reps, seconds or km totalled over the Hard Sets, against the previous Hard Sets of the same Load Type. When there are none,
   * against those of every Load Type counting the same measure, unless another row of this Exercise counts it too: a previous
   * set is never counted in two rows.
   */
  amount: (Measured<"total" | "previous"> & { verdict: Verdict }) | null;
}

/** One row of the report: an Exercise with its occurrences in the Session together, split only by Load Type. */
export interface ExerciseReport {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  hardSets: number;
  volumeKg: Kg;
  /** Null when there is no previous Session, it had no Hard Set of this Exercise, or it measured nothing comparable. */
  comparison: ExerciseComparison | null;
}

/**
 * The Session Report: duration, Hard Sets and volume, with a comparison against the previous Session. The screen puts the
 * Personal Records the Session set (`personal-records`) and its Insights (`best-practice-checks`) beside these.
 */
export interface SessionReport {
  /** Milliseconds from start to end; null while unfinished. */
  durationMs: number | null;
  hardSets: number;
  volumeKg: Kg;
  exercises: ExerciseReport[];
}

/** An Exercise's occurrences in one Session with one Load Type, their Set Logs together. */
interface Occurrences {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  bodyWeightShare: number | undefined;
  setLogs: ReportSetLog[];
}

/** The Exercise's occurrences grouped by Exercise and Load Type, in the order each first appears. */
function occurrencesOf(session: ReportSession): Occurrences[] {
  const groups = new Map<string, Occurrences>();
  for (const e of session.exercises) {
    const key = JSON.stringify([e.exerciseId, e.loadType]);
    const group = groups.get(key) ?? { ...e, bodyWeightShare: e.bodyWeightShare, setLogs: [] };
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

const compared = <T extends number>(now: T, previous: T, lowerIsBetter = false) => ({
  now,
  previous,
  verdict: verdict(now, previous, lowerIsBetter),
});

const loadOf = (logs: readonly ReportSetLog[], loadType: LoadType) => {
  const loads = hardSetsOf(logs).map((l) => l.loadKg ?? 0);
  return kg(clean(loadType === "assisted" ? Math.min(...loads) : Math.max(...loads)));
};

const amountOf = (logs: readonly ReportSetLog[]) => clean(hardSetsOf(logs).reduce((total, l) => total + l.amount, 0));

const recordsLoad = (logs: readonly ReportSetLog[]) => hardSetsOf(logs).some((l) => l.loadKg !== null);

/** Whether a load means something for these Sets of one Load Type: not a distance, and a hold only when one was recorded. */
const hasLoadToCompare = (loadType: LoadType, ...sessions: (readonly ReportSetLog[])[]) =>
  loadType !== "distance" && (loadType !== "time" || sessions.some(recordsLoad));

/** `current` and `previous` are every row of the two Sessions; `now` is one of `current`. */
function comparisonOf(now: Occurrences, current: readonly Occurrences[], previous: readonly Occurrences[]): ExerciseComparison | null {
  const performed = (rows: readonly Occurrences[]) => rows.filter((r) => r.exerciseId === now.exerciseId && hardSetCount(r.setLogs) > 0);
  const past = performed(previous);
  if (hardSetCount(now.setLogs) === 0) return null;
  const sameMeasure = (r: Occurrences) => measureFor(r.loadType) === measureFor(now.loadType);
  const sameLoadType = past.find((p) => p.loadType === now.loadType);
  const onlyRowOfItsMeasure = performed(current).filter(sameMeasure).length === 1;
  const amountPast = sameLoadType ? [sameLoadType] : onlyRowOfItsMeasure ? past.filter(sameMeasure) : [];
  const load =
    sameLoadType && hasLoadToCompare(now.loadType, now.setLogs, sameLoadType.setLogs)
      ? compared(loadOf(now.setLogs, now.loadType), loadOf(sameLoadType.setLogs, now.loadType), now.loadType === "assisted")
      : null;
  const amount = amountPast.length > 0 ? compared(amountOf(now.setLogs), amountOf(amountPast.flatMap((p) => p.setLogs))) : null;
  return load || amount
    ? {
        load: load && { kg: load.now, previousKg: load.previous, verdict: load.verdict },
        amount: amount && {
          ...measured(measureFor(now.loadType), { total: amount.now, previous: amount.previous }),
          verdict: amount.verdict,
        },
      }
    : null;
}

/**
 * `previous` is the Session before it from the same Workout Template, or null for the first.
 * `bodyWeightKg` is the body weight around the Session when known, for bodyweight and assisted volume.
 */
export function sessionReport(session: ReportSession, previous: ReportSession | null, bodyWeightKg: Kg | null): SessionReport {
  // Stryker disable next-line ArrayDeclaration: a stray entry is a row of no Exercise
  const before = previous ? occurrencesOf(previous) : [];
  const rows = occurrencesOf(session);
  const exercises = rows.map((e): ExerciseReport => ({
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    loadType: e.loadType,
    hardSets: hardSetCount(e.setLogs),
    volumeKg: volumeKg(e.setLogs, e.loadType, movedBodyWeightKg(bodyWeightKg, e)),
    comparison: comparisonOf(e, rows, before),
  }));
  return {
    durationMs: session.endedAt === null ? null : session.endedAt - session.startedAt,
    hardSets: exercises.reduce((n, e) => n + e.hardSets, 0),
    volumeKg: kg(exercises.reduce((n, e) => n + e.volumeKg, 0)),
    exercises,
  };
}

/** How much more, or less when below 0, a Session was than the one before it. */
export interface TotalsChange {
  /** Null while either is unfinished. */
  durationMs: number | null;
  hardSets: number;
  volumeKg: Kg;
}

/**
 * A Session's totals against those of `previous`, the one before it from the same Workout Template. Each is measured with the body
 * weight of its own day, as `compareSessions` does: known for only one of them, it is used for neither.
 */
export function totalsChange(session: ReportSession, previous: ReportSession, bodyWeightOn: (time: number) => Kg | null): TotalsChange {
  const weights = [bodyWeightOn(session.startedAt), bodyWeightOn(previous.startedAt)] as const;
  const [weightNow, weightThen] = weights.includes(null) ? [null, null] : weights;
  const [now, then] = [sessionReport(session, null, weightNow), sessionReport(previous, null, weightThen)];
  return {
    durationMs: now.durationMs === null || then.durationMs === null ? null : now.durationMs - then.durationMs,
    hardSets: now.hardSets - then.hardSets,
    volumeKg: kg(clean(now.volumeKg - then.volumeKg)),
  };
}

/** One Session's Hard Sets of an Exercise, as one side of a comparison. */
export type ComparedPerformance = ComparedFigures & Measured<"amount">;

/** What a side of a comparison holds beside `amount`: reps, seconds or km totalled, by the row's Load Type. */
interface ComparedFigures {
  hardSets: number;
  /** The heaviest load in kg, or the least assistance; null where the Session Report compares no load. */
  loadKg: Kg | null;
  /** Null where there is no load × reps to total: holds, distances, and assisted sets while body weight is unknown. */
  volumeKg: Kg | null;
}

/** The later Session against the earlier; a measure is null where the two have nothing of it to compare. */
interface ComparisonVerdicts {
  hardSets: Verdict;
  load: Verdict | null;
  amount: Verdict | null;
  volumeKg: Verdict | null;
}

export interface ComparisonRow {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  /** Null when that Session had no Hard Set of the Exercise under this Load Type; never both. */
  earlier: ComparedPerformance | null;
  later: ComparedPerformance | null;
  /** Null unless both Sessions performed it. */
  verdicts: ComparisonVerdicts | null;
}

function performanceOf(now: Occurrences, load: Kg | null, bodyWeightKg: Kg | null): ComparedPerformance {
  const hasVolume = measureFor(now.loadType) === "reps" && !(now.loadType === "assisted" && bodyWeightKg === null);
  return {
    hardSets: hardSetCount(now.setLogs),
    loadKg: load,
    ...measured(measureFor(now.loadType), { amount: amountOf(now.setLogs) }),
    volumeKg: hasVolume ? kg(clean(volumeKg(now.setLogs, now.loadType, movedBodyWeightKg(bodyWeightKg, now)))) : null,
  };
}

/**
 * Two Sessions side by side, ordered by when they started: a row per Exercise and Load Type with a Hard Set in
 * either, the later Session's first. Rows of different Load Types are never compared, so Set Logs from before an
 * Exercise's Load Type changed are shown as logged, with no verdict against those after it.
 *
 * `bodyWeightOn` gives the body weight on the day of a time, so each Session is measured with its own. Known for only one of
 * them, it is used for neither: a volume with the body weight in it says nothing beside one without.
 */
export function compareSessions<T extends ReportSession>(
  one: T,
  other: T,
  bodyWeightOn: (time: number) => Kg | null,
): { earlier: T; later: T; rows: ComparisonRow[] } {
  const [earlier, later] = one.startedAt <= other.startedAt ? [one, other] : [other, one];
  const weights = [bodyWeightOn(earlier.startedAt), bodyWeightOn(later.startedAt)] as const;
  const [weightThen, weightNow] = weights.includes(null) ? [null, null] : weights;
  const keyOf = (o: Occurrences) => JSON.stringify([o.exerciseId, o.loadType]);
  const performed = (s: ReportSession) => new Map(occurrencesOf(s).flatMap((o) => (hardSetCount(o.setLogs) ? [[keyOf(o), o]] : [])));
  const before = performed(earlier);
  const after = performed(later);
  const rows = [...new Set([...after.keys(), ...before.keys()])].map((key): ComparisonRow => {
    const then = before.get(key);
    const now = after.get(key);
    const { exerciseId, exerciseName, loadType } = (now ?? then)!;
    // The Session Report's rules, given only this Load Type's rows.
    const both =
      then && now
        ? comparisonOf(
            now,
            // Stryker disable next-line ArrayDeclaration: with a previous row of this Load Type, the current rows are not read
            [now],
            [then],
          )
        : null;
    const loadShown = hasLoadToCompare(loadType, then?.setLogs ?? [], now?.setLogs ?? []);
    const side = (o: Occurrences | undefined, bodyWeightKg: Kg | null) =>
      o ? performanceOf(o, loadShown ? loadOf(o.setLogs, loadType) : null, bodyWeightKg) : null;
    const [a, b] = [side(then, weightThen), side(now, weightNow)];
    return {
      exerciseId,
      exerciseName,
      loadType,
      earlier: a,
      later: b,
      verdicts:
        a && b
          ? {
              hardSets: verdict(b.hardSets, a.hardSets),
              load: both?.load?.verdict ?? null,
              // Stryker disable next-line OptionalChaining: two sides always compare their amounts
              amount: both?.amount?.verdict ?? null,
              volumeKg:
                // Stryker disable next-line LogicalOperator: volume is unknown on both sides or on neither
                a.volumeKg === null ||
                // Stryker disable next-line ConditionalExpression: an unknown later volume means an unknown earlier one
                b.volumeKg === null
                  ? null
                  : verdict(b.volumeKg, a.volumeKg),
            }
          : null,
    };
  });
  return { earlier, later, rows };
}

/** The finished Sessions `session` can be compared with: the others of its Workout Template; none for a freestyle Session. */
export function comparableSessions<T extends { id: string; workoutTemplateId: string | null }>(session: T, finished: readonly T[]): T[] {
  if (session.workoutTemplateId === null) return [];
  return finished.filter((s) => s.workoutTemplateId === session.workoutTemplateId && s.id !== session.id);
}
