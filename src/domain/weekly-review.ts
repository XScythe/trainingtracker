import {
  weekHardSets,
  weekInsights,
  type CheckedSession,
  type Insight,
  type MuscleWeek,
  type TrainingRecord,
} from "./best-practice-checks";
import { DELOAD_RULES, deloadSources, type DeloadSources } from "./deload-rules";
import { setEstimatedOneRepMaxKg } from "./estimated-one-rep-max";
import type { LoadType } from "./exercise-enrichment";
import { trendWeightRate } from "./goal-profile-targets";
import { isHardSet } from "./progression";
import type { ReportSetLog } from "./session-report";
import type { SetLogInput } from "./set-log";
import { measureFor } from "./set-prescription";
import { bodyWeightKgOn, dateText, trendWeight, weeklyTrendChangeKg } from "./trend-weight";
import type { Kg } from "./units";
import { weeklyAnalytics, weekStart } from "./weekly-analytics";

/** The Set Log facts a Weekly Review reads: those of the Best-Practice Checks, and the RIR. */
export type ReviewSetLog = ReportSetLog & Pick<SetLogInput, "side" | "rir">;

/** A finished Session as a Weekly Review reads it; a data-layer Session fits. */
export interface ReviewSession extends Omit<CheckedSession, "exercises"> {
  exercises: readonly (Omit<CheckedSession["exercises"][number], "setLogs"> & {
    setLogs: readonly ReviewSetLog[];
  })[];
}

export interface ReviewRecord extends Omit<TrainingRecord, "sessions"> {
  /** Finished Sessions, in any order. */
  sessions: readonly ReviewSession[];
}

export interface DeloadReason {
  check: "stall" | "fatigue";
  exerciseId: string;
  /** The Exercise, what was found and over how many Sessions. */
  text: string;
}

/** A Deload to plan, with why and where the reasoning comes from. */
export interface DeloadSuggestion extends DeloadSources {
  reasons: DeloadReason[];
}

export interface WeeklyReview {
  /** Monday 00:00 local time of the week reviewed, epoch milliseconds. */
  weekStart: number;
  /** Whether anything was logged that week: a Weekly Review of a week without is empty. */
  trained: boolean;
  /** Prime-mover Hard Sets per muscle, with the range they stand against. */
  hardSets: MuscleWeek[];
  range: { min: number; max: number };
  cardio: { minutes: number; moderateMinutes: number };
  /** The Trend Weight at the end of the week; null without a Weigh-in in the 7 days up to it. */
  trend: {
    trendKg: Kg;
    /** Null while the Weigh-ins span less than a week. */
    weeklyChangeKg: Kg | null;
    /** The weekly change as % of the Trend Weight, as `trendWeightRate` shows it. */
    percent: number | null;
    standing: "below" | "within" | "above" | null;
  } | null;
  insights: Insight[];
  /** Null when nothing calls for a Deload, and when there is too little history to tell. */
  deload: DeloadSuggestion | null;
}

/** The Monday 00:00 of the last completed week: the one before the week `now` is in. */
export const reviewWeekStart = (now: number): number => weekStart(now, 1);

/** What one Session did with an Exercise, as far as progress goes. */
interface Performance {
  /** The best Estimated 1RM of its Hard Sets; null when none has one. */
  oneRepMaxKg: Kg | null;
  /** The heaviest load (the least assistance, for an assisted Exercise), as a number that grows with progress. */
  load: number;
  /** The most reps (or seconds) at that load. */
  amount: number;
}

type HardSet = ReviewSetLog;

function performance(hard: readonly HardSet[], loadType: LoadType, bodyWeightKg: Kg | null): Performance {
  const oneRepMaxes = hard.flatMap((log) => setEstimatedOneRepMaxKg(log, loadType, bodyWeightKg) ?? []);
  const sign = loadType === "assisted" ? -1 : 1;
  const load = Math.max(...hard.map((log) => sign * (log.loadKg ?? 0)));
  const amount = Math.max(...hard.filter((log) => sign * (log.loadKg ?? 0) === load).map((log) => log.amount));
  return {
    oneRepMaxKg: oneRepMaxes.length === 0 ? null : (Math.max(...oneRepMaxes) as Kg),
    load,
    amount,
  };
}

/**
 * Whether `later` progressed past `earlier`: a higher Estimated 1RM, where both have one, else a heavier load, or more reps (or
 * seconds) at the same load. Beyond 12 reps there is no Estimated 1RM, so reps decide there.
 */
function beats(later: Performance, earlier: Performance): boolean {
  if (later.oneRepMaxKg !== null && earlier.oneRepMaxKg !== null) return later.oneRepMaxKg > earlier.oneRepMaxKg;
  return later.load > earlier.load || (later.load === earlier.load && later.amount > earlier.amount);
}

/** One Session's Hard Sets of an Exercise, counting what the Exercise counts now. */
interface ExerciseSession {
  hard: HardSet[];
  bodyWeightKg: Kg | null;
}

const rirText = (rir: number) => String(Number(rir.toFixed(1)));

/**
 * The mean RIR of each Session at each load that all of them have RIR recorded at, heaviest load first, as the first that
 * drifts down: no Session above the one before it, and `DELOAD_RULES.rirDrift` or more lost from the first to the last.
 */
function driftingRir(sessions: readonly ExerciseSession[]): { from: number; to: number } | null {
  const byLoad = sessions.map((s) => {
    const loads = new Map<number, number[]>();
    for (const log of s.hard) {
      if (log.rir === null) continue;
      const key = Math.round((log.loadKg ?? 0) * 1000) / 1000;
      loads.set(key, [...(loads.get(key) ?? []), log.rir]);
    }
    return loads;
  });
  const shared = [...(byLoad[0]?.keys() ?? [])].filter((load) => byLoad.every((loads) => loads.has(load))).sort((a, b) => b - a);
  for (const load of shared) {
    const means = byLoad.map((loads) => {
      const rirs = loads.get(load) ?? [];
      return rirs.reduce((sum, rir) => sum + rir, 0) / rirs.length;
    });
    const steady = means.every((mean, i) => i === 0 || mean <= (means[i - 1] ?? Infinity));
    const first = means[0] ?? 0;
    const last = means.at(-1) ?? 0;
    if (steady && first - last >= DELOAD_RULES.rirDrift) return { from: first, to: last };
  }
  return null;
}

/**
 * The reasons for a Deload from the Exercises trained in the week: for each, its last `DELOAD_RULES.sessions` Sessions up to the
 * end of the week, only those it was performed in under the Load Type and measure it has now. An Exercise with fewer is not judged.
 */
function deloadReasons(sessions: readonly ReviewSession[], weekStartAt: number, record: ReviewRecord): DeloadReason[] {
  const ordered = [...sessions].sort((a, b) => a.startedAt - b.startedAt);
  const trained = ordered.filter((s) => weekStart(s.startedAt) === weekStartAt);
  const ids = [...new Set(trained.flatMap((s) => s.exercises.map((e) => e.exerciseId)))];
  return ids.flatMap((exerciseId) => {
    const exercise = record.exerciseOf(exerciseId);
    if (!exercise || exercise.loadType === "distance") return [];
    const { loadType, name } = exercise;
    const performed = ordered.flatMap((session): ExerciseSession[] => {
      const hard = session.exercises
        .filter((e) => e.exerciseId === exerciseId && e.loadType === loadType)
        .flatMap((e) => e.setLogs.filter((log) => isHardSet(log) && log.measure === measureFor(loadType)));
      return hard.length === 0
        ? []
        : [
            {
              hard,
              bodyWeightKg: bodyWeightKgOn(record.weighIns, session.startedAt),
            },
          ];
    });
    const last = performed.slice(-DELOAD_RULES.sessions);
    // Judged only if the Exercise was trained in the week, which its last Session then was.
    if (last.length < DELOAD_RULES.sessions) return [];
    const found = `its last ${DELOAD_RULES.sessions} Sessions`;
    const [first, ...later] = last.map((s) => performance(s.hard, loadType, s.bodyWeightKg));
    const stalled = first !== undefined && later.every((p) => !beats(p, first));
    const drift = driftingRir(last);
    return [
      ...(stalled
        ? [
            {
              check: "stall" as const,
              exerciseId,
              text: `${name}: no Estimated 1RM or rep progress in ${found}`,
            },
          ]
        : []),
      ...(drift
        ? [
            {
              check: "fatigue" as const,
              exerciseId,
              text: `${name}: RIR down from ${rirText(drift.from)} to ${rirText(drift.to)} at the same load over ${found}`,
            },
          ]
        : []),
    ];
  });
}

function trendOf(record: ReviewRecord, end: number) {
  const day = dateText(end);
  const points = trendWeight(record.weighIns.filter((w) => dateText(w.recordedAt) <= day));
  const latest = points.at(-1);
  const recent = new Date(end);
  recent.setDate(recent.getDate() - 7);
  if (!latest || dateText(latest.recordedAt) < dateText(recent.getTime())) return null;
  const change = weeklyTrendChangeKg(points);
  if (change === null)
    return {
      trendKg: latest.trendKg,
      weeklyChangeKg: null,
      percent: null,
      standing: null,
    };
  const { percent, standing } = trendWeightRate(change, latest.trendKg, record.targets.trendWeightChangePercentPerWeek);
  return { trendKg: latest.trendKg, weeklyChangeKg: change, percent, standing };
}

const hasLogs = (s: ReviewSession) => s.cardioLogs.length > 0 || s.exercises.some((e) => e.setLogs.length > 0);

/** Whether anything was logged in the last completed week before `now`, so that a Weekly Review has something to show. */
export function weekWasTrained(sessions: readonly ReviewSession[], now: number): boolean {
  const start = reviewWeekStart(now);
  return sessions.some((s) => weekStart(s.startedAt) === start && hasLogs(s));
}

/**
 * The Weekly Review of the last completed week before `now`: Hard Sets per muscle against the range, cardio, Trend Weight and
 * its rate, the week's Insights, and a Deload when an Exercise stalls or tires. Weeks run Monday to Sunday, local time, and a
 * Session belongs whole to the week it started in. Set Logs from before an Exercise's Load Type changed still count as Hard Sets
 * as logged, but no Deload is judged from them.
 */
export function weeklyReview(record: ReviewRecord, now: number): WeeklyReview {
  const start = reviewWeekStart(now);
  // The last millisecond of the week, so that nothing after it is read.
  const end = weekStart(now) - 1;
  const sessions = record.sessions.filter((s) => s.startedAt <= end);
  const known: ReviewRecord = { ...record, sessions };
  const inWeek = sessions.filter((s) => weekStart(s.startedAt) === start);
  const [week] = weeklyAnalytics(inWeek, record.exerciseOf, start, null).weeks;
  const reasons = deloadReasons(sessions, start, known);
  const { min, max } = record.targets.hardSetsPerMusclePerWeek;
  return {
    weekStart: start,
    trained: weekWasTrained(inWeek, now),
    hardSets: weekHardSets(known, end),
    range: { min, max },
    cardio: {
      minutes: week?.cardioMinutes ?? 0,
      moderateMinutes: week?.moderateCardioMinutes ?? 0,
    },
    trend: trendOf(known, end),
    insights: weekInsights(known, end, "last week"),
    deload: reasons.length === 0 ? null : { reasons, ...deloadSources() },
  };
}
