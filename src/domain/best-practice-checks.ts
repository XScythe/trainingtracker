import type { LoadType, MovementPattern } from "./exercise-enrichment";
import { trendWeightRate, type ActiveTargets, type Citation } from "./goal-profile-targets";
import { isHardSet } from "./progression";
import type { Measure } from "./set-prescription";
import { dateText, trendWeight, weeklyTrendChangeKg, type WeighInInput } from "./trend-weight";
import { weeklyAnalytics, weekStart, type AnalyticsExercise, type AnalyticsSession, type TrainingWeek } from "./weekly-analytics";

/**
 * Best-Practice Checks: a Goal Profile's cited ranges, scaled by Training Experience (`goal-profile-targets`), held
 * against a Program or performed Sessions. Each check gives an Insight only where training is outside the range, and
 * none where there is not enough to judge it by.
 */

type BestPracticeCheck = "hard-sets" | "reps" | "rest" | "cardio" | "trend-weight";

export interface Insight {
  check: BestPracticeCheck;
  standing: "under" | "over";
  /** What it is about, what was found, the range and what to change. */
  text: string;
  /** Where the range comes from, and the caveat on that evidence (null when there is none). */
  citations: Citation[];
  note: string | null;
}

/**
 * The muscles a Program or a week is held to even when nothing trains them; any other muscle is checked only once
 * something does. WHO 2020 and Garber 2011 ask for muscle-strengthening work for all major muscle groups (legs, hips,
 * back, abdomen, chest, shoulders, arms); which of the app's muscles those are is editorial.
 */
const MAJOR_MUSCLES = [
  "chest",
  "lats",
  "middle back",
  "shoulders",
  "biceps",
  "triceps",
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "abdominals",
] as const;

/** What the checks read of an Exercise, as it is now. */
export interface CheckedExercise {
  name: string;
  primaryMuscles: readonly string[];
  secondaryMuscles: readonly string[];
  movementPattern: MovementPattern;
  loadType: LoadType;
}

/** The part of an Exercise Slot the checks read; a data-layer Exercise Slot fits. */
export interface CheckedSlot {
  exerciseId: string;
  supersetId: string | null;
  sets: number;
  /** What `min` and `max` count. */
  measure: Measure;
  min: number;
  max: number;
  restSeconds: number;
}

export interface MuscleProjection {
  muscle: string;
  /** Hard Sets a week for the muscle as a primary one. */
  sets: number;
  /** The sets against the range, with what to change when `insight` says so. */
  text: string;
  /** Null within the range. */
  insight: Insight | null;
}

type Range = ActiveTargets["reps"];

const insightOf = (check: BestPracticeCheck, standing: Insight["standing"], text: string, { citations, note }: Range): Insight => ({
  check,
  standing,
  text,
  citations,
  note,
});

const rangeText = (min: number, max: number) => (min === max ? `${min}` : `${min}–${max}`);

/** Minutes and seconds, e.g. "1:00". */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The muscles to report on: the major ones, and any other in `trained`. */
const musclesToCheck = (trained: Iterable<string>): string[] => [...new Set<string>([...MAJOR_MUSCLES, ...trained])];

/** `when` says which week or plan the sets are of, e.g. "a week". */
function hardSetsFound(muscle: string, sets: number, when: string, { goalProfile, hardSetsPerMusclePerWeek }: ActiveTargets): string {
  const { min, max } = hardSetsPerMusclePerWeek;
  return `${muscle}: ${sets} Hard ${sets === 1 ? "Set" : "Sets"} ${when}, ${goalProfile} target ${min}–${max}`;
}

function hardSetInsight(muscle: string, sets: number, when: string, targets: ActiveTargets): Insight | null {
  const range = targets.hardSetsPerMusclePerWeek;
  const { min, max } = range;
  if (sets >= min && sets <= max) return null;
  const found = hardSetsFound(muscle, sets, when, targets);
  return sets < min
    ? insightOf("hard-sets", "under", `${found}: add ${Math.ceil(min - sets)}`, range)
    : insightOf("hard-sets", "over", `${found}: cut ${Math.ceil(sets - max)}`, range);
}

function plannedRepInsights(name: string, { min, max }: CheckedSlot, targets: ActiveTargets): Insight[] {
  const range = targets.reps;
  const under = min < range.min;
  const over = max > range.max;
  if (!under && !over) return [];
  const found = `${name}: ${rangeText(min, max)} reps planned, ${targets.goalProfile} target ${rangeText(range.min, range.max)}`;
  // Nothing of the planned range is in the target one: moving one end would not be enough.
  if (max < range.min || min > range.max) {
    return [insightOf("reps", under ? "under" : "over", `${found}: plan ${rangeText(range.min, range.max)}`, range)];
  }
  return [
    ...(under ? [insightOf("reps", "under", `${found}: raise the bottom to ${range.min}`, range)] : []),
    ...(over ? [insightOf("reps", "over", `${found}: lower the top to ${range.max}`, range)] : []),
  ];
}

function restInsight(name: string, restSeconds: number, targets: ActiveTargets): Insight | null {
  const range = targets.restMinutes;
  const [min, max] = [range.min * 60, range.max * 60];
  if (restSeconds >= min && restSeconds <= max) return null;
  const found = `${name}: rest ${clock(restSeconds)}, ${targets.goalProfile} target ${rangeText(range.min, range.max)} min`;
  return restSeconds < min
    ? insightOf("rest", "under", `${found}: add ${clock(min - restSeconds)}`, range)
    : insightOf("rest", "over", `${found}: cut ${clock(restSeconds - max)}`, range);
}

/** The facts of a performed Session the checks read; a data-layer Session fits. */
export interface CheckedSession extends Omit<AnalyticsSession, "exercises"> {
  exercises: readonly (AnalyticsExercise & {
    supersetId: string | null;
    /** The Set Prescription it was performed under, whose rest the Rest Timer ran; null when it had none. */
    prescription: { restSeconds: number } | null;
  })[];
}

type CheckedSessionExercise = CheckedSession["exercises"][number];

/** What the checks of performed training read. */
export interface TrainingRecord {
  /** Finished Sessions, in any order. */
  sessions: readonly CheckedSession[];
  weighIns: readonly WeighInInput[];
  exerciseOf: (exerciseId: string) => CheckedExercise | null;
  targets: ActiveTargets;
}

/**
 * The Set Types the rep range is for. A drop set carries a set on at a lighter load, so its reps say nothing about the
 * range.
 */
const REP_RANGE_SET_TYPES = new Set(["working", "failure"]);

/** What makes a set easier (more reps) and harder, by Load Type; holds and distances count no reps. */
const REP_ADVICE: Partial<Record<LoadType, { easier: string; harder: string }>> = {
  external: { easier: "use a lighter load", harder: "use a heavier load" },
  bodyweight: { easier: "make the sets easier", harder: "add load" },
  assisted: { easier: "add assistance", harder: "use less assistance" },
};

/**
 * Sets outside the rep range, per Exercise. Sets logged under a Load Type the Exercise no longer has are left out: what
 * to change about their load would not fit the Exercise now.
 */
function performedRepInsights(exercises: readonly CheckedSessionExercise[], { exerciseOf, targets }: TrainingRecord): Insight[] {
  const range = targets.reps;
  const sets = new Map<string, { name: string; advice: { easier: string; harder: string }; reps: number[] }>();
  for (const performed of exercises) {
    const exercise = exerciseOf(performed.exerciseId);
    const advice = REP_ADVICE[performed.loadType];
    if (!exercise || !advice || exercise.loadType !== performed.loadType) continue;
    const reps = performed.setLogs.flatMap((s) => (s.measure === "reps" && REP_RANGE_SET_TYPES.has(s.setType) ? [s.amount] : []));
    const entry = sets.get(performed.exerciseId) ?? { name: exercise.name, advice, reps: [] };
    entry.reps.push(...reps);
    sets.set(performed.exerciseId, entry);
  }
  return [...sets.values()].flatMap(({ name, advice, reps }) => {
    const found = (count: number, side: string) =>
      `${name}: ${count} of ${reps.length} sets ${side} reps, ${targets.goalProfile} target ${rangeText(range.min, range.max)}`;
    const below = reps.filter((r) => r < range.min).length;
    const above = reps.filter((r) => r > range.max).length;
    return [
      ...(below ? [insightOf("reps", "under", `${found(below, `below ${range.min}`)}: ${advice.easier}`, range)] : []),
      ...(above ? [insightOf("reps", "over", `${found(above, `above ${range.max}`)}: ${advice.harder}`, range)] : []),
    ];
  });
}

/** The rest each Exercise was last performed with, a Superset's left out as for a Program. */
function performedRestInsights(exercises: readonly CheckedSessionExercise[], { exerciseOf, targets }: TrainingRecord): Insight[] {
  const rests = new Map<string, { name: string; restSeconds: number }>();
  for (const { exerciseId, supersetId, prescription, setLogs } of exercises) {
    const exercise = exerciseOf(exerciseId);
    if (!exercise || supersetId !== null || !prescription || !setLogs.some(isHardSet)) continue;
    rests.set(exerciseId, { name: exercise.name, restSeconds: prescription.restSeconds });
  }
  return [...rests.values()].flatMap(({ name, restSeconds }) => restInsight(name, restSeconds, targets) ?? []);
}

/** `minutes` of moderate-equivalent cardio; over the range is information, not a fault. */
function cardioInsight(minutes: number, when: string, targets: ActiveTargets): Insight | null {
  const range = targets.cardioMinutesPerWeek;
  const { min, max } = range;
  if (minutes >= min && minutes <= max) return null;
  const under = minutes < min;
  // Rounded away from the range, so that the minutes shown and the change add up to its end.
  const shown = under ? Math.floor(minutes) : Math.ceil(minutes);
  const found = `Cardio: ${shown} moderate min ${when}, ${targets.goalProfile} target ${min}–${max}`;
  return under
    ? insightOf("cardio", "under", `${found}: add ${min - shown}`, range)
    : insightOf("cardio", "over", `${found}: ${shown - max} over, for information`, range);
}

const percentText = (value: number) => `${Number(Math.abs(value).toFixed(2))}%`;
const signed = (value: number) => `${value > 0 ? "+" : ""}${value}%`;

/**
 * The weekly change of Trend Weight against the range, from the Weigh-ins up to the day of `at`. Nothing while they span
 * less than a week, or when the latest is more than a week before `at`: an old rate is not this week's.
 */
function trendWeightInsight(weighIns: readonly WeighInInput[], at: number, targets: ActiveTargets): Insight | null {
  const day = dateText(at);
  const points = trendWeight(weighIns.filter((w) => dateText(w.recordedAt) <= day));
  const latest = points.at(-1);
  const change = weeklyTrendChangeKg(points);
  const recent = new Date(at);
  recent.setDate(recent.getDate() - 7);
  if (!latest || change === null || dateText(latest.recordedAt) < dateText(recent.getTime())) return null;

  const range = targets.trendWeightChangePercentPerWeek;
  const { percent, standing } = trendWeightRate(change, latest.trendKg, range);
  if (standing === "within") return null;

  const { min, max } = range;
  const rate = percent === 0 ? "steady at 0%" : `${percent < 0 ? "losing" : "gaining"} ${percentText(percent)}`;
  // A range on one side of zero reads as losses or gains; one around zero is a band.
  const [verb, wanted] =
    max <= 0
      ? ["lose", `losing ${Math.abs(max)}–${percentText(min)}`]
      : min >= 0
        ? ["gain", `gaining ${min}–${max}%`]
        : [standing === "below" ? "lose" : "gain", `between ${signed(min)} and ${signed(max)}`];
  const by = percentText(percent - (standing === "below" ? min : max));
  // Below the range a gain must grow but a loss must shrink, and above it the other way round.
  const more = min < 0 && max > 0 ? false : (standing === "below") === (verb === "gain");
  const action = by === "0%" ? "bring it inside the band" : `${verb} ${by} ${more ? "more" : "less"} a week`;
  const text = `Trend Weight: ${rate} a week, ${targets.goalProfile} target ${wanted}: ${action}`;
  return insightOf("trend-weight", standing === "below" ? "under" : "over", text, range);
}

/** The Sessions of the week `at` is in that had started by then. */
const weekUpTo = (sessions: readonly CheckedSession[], at: number) =>
  sessions.filter((s) => s.startedAt <= at && weekStart(s.startedAt) === weekStart(at));

/** Whether anything was logged: without it there is nothing to judge a week's training by. */
const anyLogged = (sessions: readonly CheckedSession[]) =>
  sessions.some((s) => s.cardioLogs.length > 0 || s.exercises.some((e) => e.setLogs.length > 0));

/**
 * The Hard Set and cardio Insights of a week's Sessions, for the muscles `muscles` picks from it. `when` says which week.
 * No muscle is called low while a performed Exercise is unknown, since that one may have trained it.
 */
function weekTotalInsights(
  sessions: readonly CheckedSession[],
  at: number,
  when: string,
  muscles: (week: TrainingWeek) => string[],
  { exerciseOf, targets }: TrainingRecord,
): Insight[] {
  if (!anyLogged(sessions)) return [];
  const [week] = weeklyAnalytics(sessions, exerciseOf, at, null).weeks;
  if (week === undefined) return [];
  const complete = sessions.every((s) => s.exercises.every((e) => !e.setLogs.some(isHardSet) || exerciseOf(e.exerciseId) !== null));
  const sets = new Map(week.hardSets.map((m) => [m.muscle, m.primeMoverSets]));
  const hardSets = muscles(week).flatMap((muscle) => {
    const insight = hardSetInsight(muscle, sets.get(muscle) ?? 0, when, targets);
    return !insight || (insight.standing === "under" && !complete) ? [] : [insight];
  });
  const cardio = cardioInsight(week.moderateCardioMinutes, when, targets);
  return [...hardSets, ...(cardio ? [cardio] : [])];
}

/** The Insights of the week `now` is in, so far. */
export function weekInsights(record: TrainingRecord, now: number): Insight[] {
  const sessions = weekUpTo(record.sessions, now).sort((a, b) => a.startedAt - b.startedAt);
  const exercises = sessions.flatMap((s) => s.exercises);
  const trend = trendWeightInsight(record.weighIns, now, record.targets);
  return ordered([
    ...weekTotalInsights(
      sessions,
      now,
      "this week",
      (week) => musclesToCheck(week.hardSets.filter((m) => m.primeMoverSets > 0).map((m) => m.muscle)),
      record,
    ),
    ...performedRepInsights(exercises, record),
    ...performedRestInsights(exercises, record),
    ...(trend ? [trend] : []),
  ]);
}

/**
 * The Insights of one Session, for its Session Report: its own rep ranges and rests; the Hard Sets its week had reached
 * with it, for the muscles it trained as primary ones; that week's cardio up to it; and the Trend Weight of its day.
 */
export function sessionInsights(record: TrainingRecord, session: CheckedSession, now: number): Insight[] {
  const { startedAt, exercises } = session;
  const trained = new Set(
    exercises.flatMap((e) => (e.setLogs.some(isHardSet) ? (record.exerciseOf(e.exerciseId)?.primaryMuscles ?? []) : [])),
  );
  const when = weekStart(startedAt) === weekStart(now) ? "this week" : "that week";
  const trend = trendWeightInsight(record.weighIns, startedAt, record.targets);
  return ordered([
    ...weekTotalInsights(weekUpTo(record.sessions, startedAt), startedAt, when, () => [...trained], record),
    ...performedRepInsights(exercises, record),
    ...performedRestInsights(exercises, record),
    ...(trend ? [trend] : []),
  ]);
}

/** The Insights with any that say the same thing once, grouped by check in the order the screens show them. */
function ordered(insights: readonly Insight[]): Insight[] {
  const order: readonly BestPracticeCheck[] = ["hard-sets", "reps", "rest", "cardio", "trend-weight"];
  const unique = new Map(insights.map((i) => [i.text, i]));
  return [...unique.values()].sort((a, b) => order.indexOf(a.check) - order.indexOf(b.check));
}

/**
 * A Program's Exercise Slots, across all its Workout Templates, before it is run: the Hard Sets each muscle would get in
 * a week in which every Workout Template is done once, each with its Insight, and beside them the Insights on the
 * Program's rep ranges and rests. A cardio Exercise is
 * left out: it is logged as a Cardio Log, never as Hard Sets. While a slot's Exercise is unknown, no muscle is called low,
 * since the unknown one may train it.
 */
export function programChecks(
  slots: readonly CheckedSlot[],
  exerciseOf: (exerciseId: string) => CheckedExercise | null,
  targets: ActiveTargets,
): { hardSets: MuscleProjection[]; insights: Insight[] } {
  const known = slots.flatMap((slot) => {
    const exercise = exerciseOf(slot.exerciseId);
    return exercise && exercise.movementPattern !== "cardio" ? [{ slot, exercise }] : [];
  });
  if (known.length === 0) return { hardSets: [], insights: [] };
  const complete = slots.every((slot) => exerciseOf(slot.exerciseId) !== null);

  const sets = new Map<string, number>();
  for (const { slot, exercise } of known) {
    for (const muscle of new Set(exercise.primaryMuscles)) sets.set(muscle, (sets.get(muscle) ?? 0) + slot.sets);
  }
  const hardSets = musclesToCheck(sets.keys()).map((muscle) => {
    const count = sets.get(muscle) ?? 0;
    const found = hardSetInsight(muscle, count, "a week", targets);
    const insight = found?.standing === "under" && !complete ? null : found;
    return { muscle, sets: count, text: insight?.text ?? hardSetsFound(muscle, count, "a week", targets), insight };
  });

  const insights = known.flatMap(({ slot, exercise }) => {
    // In a Superset the other Exercises are done between two sets of one, so its rest is not the rest the range is for.
    const restCounts = slot.supersetId === null;
    const rest = restCounts ? restInsight(exercise.name, slot.restSeconds, targets) : null;
    return [...(slot.measure === "reps" ? plannedRepInsights(exercise.name, slot, targets) : []), ...(rest ? [rest] : [])];
  });
  return { hardSets, insights: ordered(insights) };
}
