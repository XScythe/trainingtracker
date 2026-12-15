import type { MovementPattern } from "./exercise-enrichment";
import type { ActiveTargets, Citation } from "./goal-profile-targets";
import type { Measure } from "./set-prescription";

/**
 * Best-Practice Checks: a Goal Profile's cited ranges, scaled by Training Experience (`goal-profile-targets`), held
 * against a Program or performed Sessions. Each check gives an Insight only where training is outside the range, and
 * none where there is not enough to judge it by.
 */

export type BestPracticeCheck = "hard-sets" | "reps" | "rest" | "cardio" | "trend-weight";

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
function hardSetInsight(muscle: string, sets: number, when: string, targets: ActiveTargets): Insight | null {
  const range = targets.hardSetsPerMusclePerWeek;
  const { min, max } = range;
  if (sets >= min && sets <= max) return null;
  const found = `${muscle}: ${sets} Hard ${sets === 1 ? "Set" : "Sets"} ${when}, ${targets.goalProfile} target ${min}–${max}`;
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
    const insight = hardSetInsight(muscle, count, "a week", targets);
    return { muscle, sets: count, insight: insight?.standing === "under" && !complete ? null : insight };
  });

  const insights = known.flatMap(({ slot, exercise }) => {
    // In a Superset the other Exercises are done between two sets of one, so its rest is not the rest the range is for.
    const restCounts = slot.supersetId === null;
    const rest = restCounts ? restInsight(exercise.name, slot.restSeconds, targets) : null;
    return [...(slot.measure === "reps" ? plannedRepInsights(exercise.name, slot, targets) : []), ...(rest ? [rest] : [])];
  });
  return { hardSets, insights: ordered(insights) };
}
