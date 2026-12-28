import {
  weekHardSets,
  weekInsights,
  type CheckedSession,
  type Insight,
  type MuscleWeek,
  type TrainingRecord,
} from "./best-practice-checks";
import { DELOAD_RULES } from "./deload-rules";
import { movedBodyWeightKg } from "./body-weight-share";
import { effectiveLoadKg } from "./effective-load";
import { setEstimatedOneRepMaxKg } from "./estimated-one-rep-max";
import type { LoadType } from "./exercise-enrichment";
import { trendWeightRate } from "./goal-profile-targets";
import { isHardSet } from "./progression";
import type { ReportSetLog } from "./session-report";
import type { SetLogInput } from "./set-log";
import { measureFor } from "./set-prescription";
import { bodyWeightByDay, dateText, trendWeight, weeklyTrendChangeKg, type WeighInInput } from "./trend-weight";
import type { Kg } from "./units";
import type { FirstWeekday } from "./training-days";
import { weeklyAnalytics, weekStart } from "./weekly-analytics";

/** The Set Log facts a Weekly Review reads: those of the Best-Practice Checks, and the RIR. */
export type ReviewSetLog = ReportSetLog & Pick<SetLogInput, "side" | "rir">;

/** A finished Session as a Weekly Review reads it; a data-layer Session fits. */
export interface ReviewSession extends Omit<CheckedSession, "exercises"> {
  exercises: readonly (Omit<CheckedSession["exercises"][number], "setLogs"> & { setLogs: readonly ReviewSetLog[] })[];
}

export interface ReviewRecord extends Omit<TrainingRecord, "sessions"> {
  /** Finished Sessions, in any order. */
  sessions: readonly ReviewSession[];
}

interface DeloadReason {
  check: "stall" | "fatigue";
  exerciseId: string;
  /** The Exercise. */
  name: string;
  /** What was found and over how many Sessions. */
  text: string;
}

/** A Deload to plan, with why. */
export interface DeloadSuggestion {
  reasons: DeloadReason[];
}

export interface WeeklyReview {
  /** 00:00 local time on the first day of the week reviewed, epoch milliseconds. */
  weekStart: number;
  /** Whether anything was logged that week. */
  trained: boolean;
  /**
   * Whether the review has something to show: the week was trained, or a Weigh-in near its end gives a Trend Weight. The
   * badge on Home and the screen both go by this, and a Deload, an Insight and the Hard Sets all imply it.
   */
  ready: boolean;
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

/** The first day, 00:00, of the last completed week: the one before the week `now` is in. */
export const reviewWeekStart = (now: number, firstWeekday: FirstWeekday): number => weekStart(now, firstWeekday, 1);

/**
 * A load as Sessions compare it: as it was entered, and what the set moved in kg where that can be known (a bodyweight set moves
 * the body weight plus its added load, an assisted one the body weight less its assistance, so neither is known without the body
 * weight). Both grow with progress, so less assistance ranks higher.
 */
interface Load {
  entered: number;
  moved: number | null;
}

const rounded = (value: number) => Math.round(value * 1000) / 1000;

function loadOf(log: HardSet, loadType: LoadType, bodyWeightKg: Kg | null): Load {
  const bodyMoving = loadType === "bodyweight" || loadType === "assisted";
  const moved = effectiveLoadKg(loadType, log.loadKg, bodyWeightKg) ?? (bodyMoving ? null : 0);
  const entered = rounded(log.loadKg ?? 0);
  return { entered: loadType === "assisted" ? -entered : entered, moved: moved === null ? null : rounded(moved) };
}

/** What one Session did with one side of an Exercise, or with all of an Exercise that has no sides, as far as progress goes. */
interface Performance {
  /** The best Estimated 1RM of its Hard Sets; null when none has one. */
  oneRepMaxKg: Kg | null;
  /** The heaviest load of its Hard Sets. */
  top: Load;
  /** The reps (or seconds) of every Hard Set at each load, entered and moved, the most first. */
  amounts: Map<string, number[]>;
}

type HardSet = ReviewSetLog;

function performance(hard: readonly HardSet[], loadType: LoadType, bodyWeightKg: Kg | null): Performance {
  let oneRepMaxKg: Kg | null = null;
  const amounts = new Map<string, number[]>();
  const top: Load = { entered: -Infinity, moved: null };
  for (const log of hard) {
    const estimate = setEstimatedOneRepMaxKg(log, loadType, bodyWeightKg);
    if (estimate !== null && (oneRepMaxKg === null || estimate > oneRepMaxKg)) oneRepMaxKg = estimate;
    const { entered, moved } = loadOf(log, loadType, bodyWeightKg);
    for (const key of [`entered:${entered}`, ...(moved === null ? [] : [`moved:${moved}`])])
      amounts.set(key, [...(amounts.get(key) ?? []), log.amount]);
    top.entered = Math.max(top.entered, entered);
    if (moved !== null) top.moved = Math.max(top.moved ?? -Infinity, moved);
  }
  for (const atLoad of amounts.values()) atLoad.sort((a, b) => b - a);
  return { oneRepMaxKg, top, amounts };
}

/** A Session's `Performance` of each side it logged; one under null for sets without a side. */
type Performances = Map<ReviewSetLog["side"], Performance>;

function performances(hard: readonly HardSet[], loadType: LoadType, bodyWeightKg: Kg | null): Performances {
  const sides = new Set(hard.map((log) => log.side));
  return new Map(
    [...sides].map((side) => [
      side,
      performance(
        hard.filter((log) => log.side === side),
        loadType,
        bodyWeightKg,
      ),
    ]),
  );
}

/**
 * A load the lifter made heavier that also moved more, where both Sessions know what was moved: a changing body weight alone adds
 * no load, and neither does added load (or less assistance) that only makes up for a lighter body.
 */
const heavier = (later: Load, earlier: Load): boolean =>
  later.entered > earlier.entered && (later.moved === null || earlier.moved === null || later.moved > earlier.moved);

/**
 * Whether `later` progressed past `earlier`: a higher Estimated 1RM, where both have one, else a heavier load; and, whichever
 * of those applies, more reps (or seconds) in any set at a load both did, entered or moved. The sets at a load are compared by
 * rank, the best with the best, the second best with the second best and so on, so the order they were done in does not count,
 * and a set with none to compare it with (one added at the same reps, say) is more volume, not more reps. Beyond 12 reps there
 * is no Estimated 1RM, so reps decide there.
 */
function beats(later: Performance, earlier: Performance): boolean {
  if (later.oneRepMaxKg !== null && earlier.oneRepMaxKg !== null) {
    if (later.oneRepMaxKg > earlier.oneRepMaxKg) return true;
  } else if (heavier(later.top, earlier.top)) return true;
  return [...later.amounts].some(([load, amounts]) => {
    const before = earlier.amounts.get(load) ?? [];
    return amounts.some((amount, rank) => amount > (before[rank] ?? Infinity));
  });
}

/**
 * Whether any side of `later` progressed past the same side of `earlier`. Sets without a side (an import records none) are
 * compared with each side of a Session that has them.
 */
function progressed(later: Performances, earlier: Performances): boolean {
  return [...later].some(([side, p]) => {
    const same = earlier.get(side) ?? earlier.get(null);
    const before = same ? [same] : side === null ? [...earlier.values()] : [];
    return before.some((q) => beats(p, q));
  });
}

/** One Session's Hard Sets of an Exercise, counting what the Exercise counts now. */
interface ExerciseSession {
  startedAt: number;
  hard: HardSet[];
  bodyWeightKg: Kg | null;
}

const rirText = (rir: number) => String(Number(rir.toFixed(1)));

/**
 * The mean RIR of each Session over the same work that all of them have RIR recorded for, heaviest first, as the first that drifts
 * down: no Session above the one before it, and `DELOAD_RULES.rirDrift` or more lost from the first to the last. The same work
 * is the same side, the same load and the same reps (or seconds): with more reps at a lower RIR the work is more, and RIR
 * falling over it is progress. A load is the one the set moved where the body weight is known, so that a changing body weight
 * is a changing load, and an added load or an assistance that makes up for it the same one.
 */
function driftingRir(sessions: readonly ExerciseSession[], loadType: LoadType): { from: number; to: number } | null {
  const ranks = new Map<string, [number, number]>();
  const byWork = sessions.map((s) => {
    const work = new Map<string, number[]>();
    for (const log of s.hard) {
      if (log.rir === null) continue;
      const { entered, moved } = loadOf(log, loadType, s.bodyWeightKg);
      const load = moved === null ? `entered:${entered}` : `moved:${moved}`;
      const key = `${log.side ?? ""}|${load}|${rounded(log.amount)}`;
      ranks.set(key, [moved ?? entered, log.amount]);
      work.set(key, [...(work.get(key) ?? []), log.rir]);
    }
    return work;
  });
  const shared = [...(byWork[0]?.keys() ?? [])]
    .filter((key) => byWork.every((work) => work.has(key)))
    .sort((a, b) => {
      const [loadA = 0, amountA = 0] = ranks.get(a) ?? [];
      const [loadB = 0, amountB = 0] = ranks.get(b) ?? [];
      return loadB - loadA || amountB - amountA;
    });
  for (const key of shared) {
    const means = byWork.map((work) => {
      const rirs = work.get(key) ?? [];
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
 * end of the week, only those it was performed in under the Load Type and measure it has now, and only if the last of them is in
 * the week: an Exercise whose Hard Sets under what it is now are all from earlier weeks was not trained in this one, whatever
 * else of it was logged. An Exercise with fewer Sessions is not judged.
 */
function deloadReasons(sessions: readonly ReviewSession[], weekStartAt: number, record: ReviewRecord): DeloadReason[] {
  const ordered = [...sessions].sort((a, b) => a.startedAt - b.startedAt);
  // Only an Exercise of the week can be judged, so the years before it are walked for those alone, and no further than needed.
  const inWeek = new Set(
    ordered.filter((s) => weekStart(s.startedAt, record.firstWeekday) === weekStartAt).flatMap((s) => s.exercises.map((e) => e.exerciseId)),
  );
  const ids = [...new Set(ordered.flatMap((s) => s.exercises.map((e) => e.exerciseId)))].filter((id) => inWeek.has(id));
  const bodyWeightOn = bodyWeightByDay(record.weighIns);
  return ids.flatMap((exerciseId) => {
    const exercise = record.exerciseOf(exerciseId);
    if (!exercise || exercise.loadType === "distance") return [];
    const { loadType, name } = exercise;
    const last: ExerciseSession[] = [];
    for (let i = ordered.length - 1; i >= 0 && last.length < DELOAD_RULES.sessions; i--) {
      const session = ordered[i]!;
      const hard = session.exercises
        .filter((e) => e.exerciseId === exerciseId && e.loadType === loadType)
        .flatMap((e) => e.setLogs.filter((log) => isHardSet(log) && log.measure === measureFor(loadType)));
      if (hard.length > 0) {
        const share = session.exercises.find((e) => e.exerciseId === exerciseId) ?? {};
        last.unshift({ startedAt: session.startedAt, hard, bodyWeightKg: movedBodyWeightKg(bodyWeightOn(session.startedAt), share) });
      }
    }
    // Judged only if it was trained in the week, which its last Session then was.
    const latest = last.at(-1);
    if (last.length < DELOAD_RULES.sessions || !latest || weekStart(latest.startedAt, record.firstWeekday) !== weekStartAt) return [];
    const found = `its last ${DELOAD_RULES.sessions} Sessions`;
    const [first, ...later] = last.map((s) => performances(s.hard, loadType, s.bodyWeightKg));
    const stalled = first !== undefined && later.every((p) => !progressed(p, first));
    const drift = driftingRir(last, loadType);
    return [
      ...(stalled ? [{ check: "stall" as const, exerciseId, name, text: `No Estimated 1RM or rep progress in ${found}` }] : []),
      ...(drift
        ? [
            {
              check: "fatigue" as const,
              exerciseId,
              name,
              text: `Reps to spare down from ${rirText(drift.from)} to ${rirText(drift.to)} at the same load and ${measureFor(loadType)} over ${found}`,
            },
          ]
        : []),
    ];
  });
}

/** The Trend Weight points up to the end of the week, or null when the latest Weigh-in is more than a week before it. */
function recentTrendPoints(weighIns: readonly WeighInInput[], end: number) {
  const day = dateText(end);
  const points = trendWeight(weighIns.filter((w) => dateText(w.recordedAt) <= day));
  const latest = points.at(-1);
  const recent = new Date(end);
  recent.setDate(recent.getDate() - 7);
  return latest && dateText(latest.recordedAt) >= dateText(recent.getTime()) ? points : null;
}

function trendOf(record: ReviewRecord, end: number): WeeklyReview["trend"] {
  const points = recentTrendPoints(record.weighIns, end);
  const latest = points?.at(-1);
  if (!points || !latest) return null;
  const change = weeklyTrendChangeKg(points);
  if (change === null) return { trendKg: latest.trendKg, weeklyChangeKg: null, percent: null, standing: null };
  const { percent, standing } = trendWeightRate(change, latest.trendKg, record.targets.trendWeightChangePercentPerWeek);
  return { trendKg: latest.trendKg, weeklyChangeKg: change, percent, standing };
}

const hasLogs = (s: ReviewSession) => s.cardioLogs.length > 0 || s.exercises.some((e) => e.setLogs.length > 0);

/** Whether anything was logged in the last completed week before `now`. */
function weekWasTrained(sessions: readonly ReviewSession[], now: number, firstWeekday: FirstWeekday): boolean {
  const start = reviewWeekStart(now, firstWeekday);
  return sessions.some((s) => weekStart(s.startedAt, firstWeekday) === start && hasLogs(s));
}

/**
 * Whether the last completed week before `now` has a Weekly Review to show: something was logged in it, or a Weigh-in near its
 * end gives a Trend Weight. Everything else a review holds (Hard Sets, cardio, Insights, a Deload) comes from logged Sessions or
 * that Trend Weight, so none of it exists without this. It needs no Goal Profile, and only the week's own Sessions.
 */
export function weekIsReady(
  sessions: readonly ReviewSession[],
  weighIns: readonly WeighInInput[],
  now: number,
  firstWeekday: FirstWeekday,
): boolean {
  return weekWasTrained(sessions, now, firstWeekday) || recentTrendPoints(weighIns, weekStart(now, firstWeekday) - 1) !== null;
}

/**
 * The Weekly Review of the last completed week before `now`: Hard Sets per muscle against the range, cardio, Trend Weight and
 * its rate, the week's Insights, and a Deload when an Exercise stalls or tires. Weeks run from `firstWeekday`, local time, and a
 * Session belongs whole to the week it started in. Set Logs from before an Exercise's Load Type changed still count as Hard Sets
 * as logged, but no Deload is judged from them.
 */
export function weeklyReview(record: ReviewRecord, now: number): WeeklyReview {
  const { firstWeekday } = record;
  const start = reviewWeekStart(now, firstWeekday);
  // The last millisecond of the week, so that nothing after it is read.
  const end = weekStart(now, firstWeekday) - 1;
  const sessions = record.sessions.filter((s) => s.startedAt <= end);
  const known: ReviewRecord = { ...record, sessions };
  const inWeek = sessions.filter((s) => weekStart(s.startedAt, firstWeekday) === start);
  const [week] = weeklyAnalytics(inWeek, record.exerciseOf, start, firstWeekday).weeks;
  const reasons = deloadReasons(sessions, start, known);
  const { min, max } = record.targets.hardSetsPerMusclePerWeek;
  return {
    weekStart: start,
    trained: weekWasTrained(inWeek, now, firstWeekday),
    ready: weekIsReady(inWeek, record.weighIns, now, firstWeekday),
    hardSets: weekHardSets(known, end),
    range: { min, max },
    cardio: { minutes: week?.cardioMinutes ?? 0, moderateMinutes: week?.moderateCardioMinutes ?? 0 },
    trend: trendOf(known, end),
    insights: weekInsights(known, end, "last week"),
    deload: reasons.length === 0 ? null : { reasons },
  };
}
