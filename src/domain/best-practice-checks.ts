import { durationText } from "./duration";
import type { LoadType } from "./exercise-enrichment";
import { trendWeightRate, type ActiveTargets } from "./goal-profile-targets";
import { isHardSet } from "./progression";
import { repRangeFor, type Measured } from "./set-prescription";
import { dateText, isRecentWeighIn, trendWeight, weeklyTrendChangeKg, type WeighInInput } from "./trend-weight";
import type { FirstWeekday } from "./training-days";
import { weeklyAnalytics, weekStart, type AnalyticsExercise, type AnalyticsSession, type TrainingWeek } from "./weekly-analytics";

/**
 * Best-Practice Checks: a Goal Profile's cited ranges, scaled by Training Experience (`goal-profile-targets`), held
 * against a Program or performed Sessions. Each check gives an Insight only where training is outside the range, and
 * none where there is not enough to judge it by.
 */

export type BestPracticeCheck = "hard-sets" | "reps" | "rest" | "cardio" | "trend-weight";

export interface Insight {
  check: BestPracticeCheck;
  standing: "under" | "over";
  /** What it is about: a muscle, an Exercise, cardio or the Trend Weight. */
  subject: string;
  /** What was found and the range. */
  found: string;
  /** What to change. */
  action: string;
  /** The amount found and its range, where a bar can draw them; null where they are not one number. */
  amount: { value: number; min: number; max: number } | null;
  /** All of it in one line. */
  text: string;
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
  loadType: LoadType;
  requiredEquipment?: readonly string[];
}

/** The part of an Exercise Slot the checks read; a data-layer Exercise Slot fits. */
export type CheckedSlot = { exerciseId: string; supersetId: string | null; sets: number; restSeconds: number } & Measured<"min" | "max">;

export interface MuscleProjection {
  muscle: string;
  /** Hard Sets a week for the muscle as a primary one. */
  sets: number;
  /** The sets against the range, with what to change when `insight` says so. */
  text: string;
  /** Null within the range. */
  insight: Insight | null;
}

const insightOf = (
  check: BestPracticeCheck,
  standing: Insight["standing"],
  { subject, found }: Pick<Insight, "subject" | "found">,
  action: string,
  amount: Insight["amount"] = null,
): Insight => ({ check, standing, subject, found, action, amount, text: `${subject}: ${found}: ${action}` });

const rangeText = (min: number, max: number) => (min === max ? `${min}` : `${min}–${max}`);

/** The muscles to report on: the major ones, and any other in `trained`. */
const musclesToCheck = (trained: Iterable<string>): string[] => [...new Set<string>([...MAJOR_MUSCLES, ...trained])];

/** `when` says which week or plan the sets are of, e.g. "a week". */
function hardSetsFound(sets: number, when: string, { goalProfile, hardSetsPerMusclePerWeek }: ActiveTargets): string {
  const { min, max } = hardSetsPerMusclePerWeek;
  return `${sets} Hard ${sets === 1 ? "Set" : "Sets"} ${when}, ${goalProfile} target ${min}–${max}`;
}

/** What the texts call the week that is not over: a total under its range is not too low yet, and says how much is to go. */
const THIS_WEEK = "this week";
const missing = (amount: number, when: string) => (when === THIS_WEEK ? `${amount} to go` : `add ${amount}`);

function hardSetInsight(muscle: string, sets: number, when: string, targets: ActiveTargets): Insight | null {
  const range = targets.hardSetsPerMusclePerWeek;
  const { min, max } = range;
  if (sets >= min && sets <= max) return null;
  const about = { subject: muscle, found: hardSetsFound(sets, when, targets) };
  const amount = { value: sets, min, max };
  return sets < min
    ? insightOf("hard-sets", "under", about, missing(Math.ceil(min - sets), when), amount)
    : insightOf("hard-sets", "over", about, `cut ${Math.ceil(sets - max)}`, amount);
}

/** The reps an Exercise is judged by: the Goal Profile's, but for one too light for them. */
function repsFor(exercise: CheckedExercise, { reps }: ActiveTargets) {
  const [min, max] = repRangeFor(exercise, [reps.min, reps.max]);
  return { min, max };
}

/** `min` and `max` are a slot's rep bounds, so only for a slot that counts reps. */
function plannedRepInsights(exercise: CheckedExercise, { min, max }: { min: number; max: number }, targets: ActiveTargets): Insight[] {
  const range = repsFor(exercise, targets);
  const under = min < range.min;
  const over = max > range.max;
  if (!under && !over) return [];
  const about = {
    subject: exercise.name,
    found: `${rangeText(min, max)} reps planned, ${targets.goalProfile} target ${rangeText(range.min, range.max)}`,
  };
  // Nothing of the planned range is in the target one: moving one end would not be enough.
  if (max < range.min || min > range.max) {
    return [insightOf("reps", under ? "under" : "over", about, `plan ${rangeText(range.min, range.max)}`)];
  }
  return [
    ...(under ? [insightOf("reps", "under", about, `raise the bottom to ${range.min}`)] : []),
    ...(over ? [insightOf("reps", "over", about, `lower the top to ${range.max}`)] : []),
  ];
}

function restInsight(name: string, restSeconds: number, targets: ActiveTargets): Insight | null {
  const range = targets.restMinutes;
  const [min, max] = [range.min * 60, range.max * 60];
  if (restSeconds >= min && restSeconds <= max) return null;
  const about = {
    subject: name,
    found: `rest ${durationText(restSeconds)}, ${targets.goalProfile} target ${rangeText(range.min, range.max)}m`,
  };
  return restSeconds < min
    ? insightOf("rest", "under", about, `add ${durationText(min - restSeconds)}`)
    : insightOf("rest", "over", about, `cut ${durationText(restSeconds - max)}`);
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
  /** The weekday its weeks begin with. */
  firstWeekday: FirstWeekday;
}

/**
 * The Set Types the rep range and the rest are for. A drop set carries a set on at a lighter load, so its reps say nothing
 * about the range.
 */
const FULL_SET_TYPES = new Set(["working", "failure"]);

/**
 * Sets outside the rep range, per Exercise, each side of the range with the reps to aim for in those sets. Never a change
 * of load: whether one is needed hangs on the effort left in each set and the load it was done with, so the advice stays
 * with what was counted. Sets logged under a Load Type the Exercise no longer has are left out.
 */
function performedRepInsights(exercises: readonly CheckedSessionExercise[], { exerciseOf, targets }: TrainingRecord): Insight[] {
  const sets = new Map<string, { exercise: CheckedExercise; reps: number[] }>();
  for (const performed of exercises) {
    const exercise = exerciseOf(performed.exerciseId);
    if (!exercise || exercise.loadType !== performed.loadType) continue;
    const reps = performed.setLogs.flatMap((s) => (s.measure === "reps" && FULL_SET_TYPES.has(s.setType) ? [s.amount] : []));
    const entry = sets.get(performed.exerciseId) ?? { exercise, reps: [] };
    entry.reps.push(...reps);
    sets.set(performed.exerciseId, entry);
  }
  return [...sets.values()].flatMap(({ exercise, reps }) => {
    const range = repsFor(exercise, targets);
    const insight = (standing: Insight["standing"], count: number, side: string, aim: string) =>
      insightOf(
        "reps",
        standing,
        {
          subject: exercise.name,
          found: `${count} of ${reps.length} sets ${side} reps, ${targets.goalProfile} target ${rangeText(range.min, range.max)}`,
        },
        `aim for ${aim} in ${count === 1 ? "that set" : "those sets"}`,
      );
    const below = reps.filter((r) => r < range.min).length;
    const above = reps.filter((r) => r > range.max).length;
    return [
      ...(below ? [insight("under", below, `below ${range.min}`, `${range.min} reps or more`)] : []),
      ...(above ? [insight("over", above, `above ${range.max}`, `${range.max} reps or fewer`)] : []),
    ];
  });
}

/**
 * Whether a rest fell between two of these sets: two working or failure sets of the same side. A drop set carries the set
 * before it on without one, a warm-up's rest is not the rest the range is for, and one set of each side is one set.
 */
function restedBetweenSets(setLogs: CheckedSessionExercise["setLogs"]): boolean {
  const sides = setLogs.filter((s) => FULL_SET_TYPES.has(s.setType)).map((s) => s.side);
  return new Set(sides).size < sides.length;
}

/** The rest each Exercise was last performed with between two sets, a Superset's left out as for a Program. */
function performedRestInsights(exercises: readonly CheckedSessionExercise[], { exerciseOf, targets }: TrainingRecord): Insight[] {
  const rests = new Map<string, { name: string; restSeconds: number }>();
  for (const { exerciseId, supersetId, prescription, setLogs } of exercises) {
    const exercise = exerciseOf(exerciseId);
    if (!exercise || supersetId !== null || !prescription || !restedBetweenSets(setLogs)) continue;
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
  const about = { subject: "Cardio", found: `${shown} moderate min ${when}, ${targets.goalProfile} target ${min}–${max}` };
  const amount = { value: shown, min, max };
  return under
    ? insightOf("cardio", "under", about, missing(min - shown, when), amount)
    : insightOf("cardio", "over", about, `${shown - max} min over, no need to cut`, amount);
}

/**
 * A rate, or a change of one, as it reads. `trendWeightRate` rounds a rate only as far as keeps it on its side of each end,
 * so this only drops the noise of floating-point subtraction: rounding further could show a rate as an end it is not on.
 */
const percentText = (value: number) => `${Number(Math.abs(value).toFixed(6))}%`;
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
  if (!latest || change === null || !isRecentWeighIn(latest, at)) return null;

  const range = targets.trendWeightChangePercentPerWeek;
  const { percent, standing } = trendWeightRate(change, latest.trendKg, range);
  if (standing === "within") return null;

  const { min, max, exclusive } = range;
  const rate = percent === 0 ? "steady at 0%" : `${percent < 0 ? "losing" : "gaining"} ${percentText(percent)}`;
  // A range on one side of zero reads as losses or gains; one around zero is a band.
  const [verb, wanted] =
    max <= 0
      ? ["lose", `losing ${Math.abs(max)}–${percentText(min)}`]
      : min >= 0
        ? ["gain", `gaining ${min}–${max}%`]
        : [standing === "below" ? "lose" : "gain", `above ${signed(min)} and below ${signed(max)}`];
  const end = standing === "below" ? min : max;
  // Below the range a gain must grow but a loss must shrink, and above it the other way round.
  const more = min < 0 && max > 0 ? false : (standing === "below") === (verb === "gain");
  // The ends of an exclusive range are outside it, so no change that reaches one is enough: say what to stay under.
  const action = exclusive ? `${verb} less than ${percentText(end)}` : `${verb} ${percentText(percent - end)} ${more ? "more" : "less"}`;
  const about = { subject: "Trend Weight", found: `${rate} a week, ${targets.goalProfile} target ${wanted}` };
  return insightOf("trend-weight", standing === "below" ? "under" : "over", about, `${action} a week`);
}

/** The Sessions of the week `at` is in. */
const inWeekOf = ({ sessions, firstWeekday }: TrainingRecord, at: number) =>
  sessions.filter((s) => weekStart(s.startedAt, firstWeekday) === weekStart(at, firstWeekday));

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
  { exerciseOf, targets, firstWeekday }: TrainingRecord,
): Insight[] {
  if (!anyLogged(sessions)) return [];
  const [week] = weeklyAnalytics(sessions, exerciseOf, at, firstWeekday).weeks;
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

/** One muscle's prime-mover Hard Sets in a week, and where they stand against the Goal Profile's range. */
export interface MuscleWeek {
  muscle: string;
  /** The Hard Sets that trained it as a primary muscle, each in full: what the range counts. */
  sets: number;
  /** Null for a muscle that is low while a performed Exercise is unknown, since that one may have trained it. */
  standing: "under" | "within" | "over" | null;
}

/**
 * The muscles of the week `at` is in, each with its prime-mover Hard Sets against the range: the major ones, and any other the
 * week trained. None while nothing was logged that week.
 */
export function weekHardSets(record: TrainingRecord, at: number): MuscleWeek[] {
  const { exerciseOf, targets, firstWeekday } = record;
  const sessions = inWeekOf(record, at);
  if (!anyLogged(sessions)) return [];
  const [week] = weeklyAnalytics(sessions, exerciseOf, at, firstWeekday).weeks;
  if (week === undefined) return [];
  const complete = sessions.every((s) => s.exercises.every((e) => !e.setLogs.some(isHardSet) || exerciseOf(e.exerciseId) !== null));
  const sets = new Map(week.hardSets.map((m) => [m.muscle, m.primeMoverSets]));
  return musclesToCheck(week.hardSets.filter((m) => m.primeMoverSets > 0).map((m) => m.muscle)).map((muscle) => {
    const count = sets.get(muscle) ?? 0;
    const standing = hardSetInsight(muscle, count, "", targets)?.standing ?? "within";
    return { muscle, sets: count, standing: standing === "under" && !complete ? null : standing };
  });
}

/** The Insights of the week `now` is in, so far; `when` is how their text names that week. */
export function weekInsights(record: TrainingRecord, now: number, when = THIS_WEEK): Insight[] {
  const sessions = inWeekOf(record, now)
    .filter((session) => session.startedAt <= now)
    .sort((a, b) => a.startedAt - b.startedAt);
  const exercises = sessions.flatMap((s) => s.exercises);
  const trend = trendWeightInsight(record.weighIns, now, record.targets);
  return ordered([
    ...weekTotalInsights(
      sessions,
      now,
      when,
      (week) => musclesToCheck(week.hardSets.filter((m) => m.primeMoverSets > 0).map((m) => m.muscle)),
      record,
    ),
    ...performedRepInsights(exercises, record),
    ...performedRestInsights(exercises, record),
    ...(trend ? [trend] : []),
  ]);
}

/**
 * The Insights of one Session, for its Session Report: its own rep ranges and rests; the Hard Sets of its whole week, later
 * Sessions included, for the muscles it trained as primary ones; that week's cardio; and the Trend Weight of its day.
 */
export function sessionInsights(record: TrainingRecord, session: CheckedSession, now: number): Insight[] {
  const { startedAt, exercises } = session;
  const trained = new Set(
    exercises.flatMap((e) => (e.setLogs.some(isHardSet) ? (record.exerciseOf(e.exerciseId)?.primaryMuscles ?? []) : [])),
  );
  const when = weekStart(startedAt, record.firstWeekday) === weekStart(now, record.firstWeekday) ? THIS_WEEK : "that week";
  const trend = trendWeightInsight(record.weighIns, startedAt, record.targets);
  return ordered([
    ...weekTotalInsights(inWeekOf(record, startedAt), startedAt, when, () => [...trained], record),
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
 * Program's rep ranges and rests. Every slot counts, a cardio Exercise's too: it is performed as Hard Sets, apart from
 * any Cardio Log of the Exercise. A slot of one set has no rest between sets to judge. While a slot's Exercise is unknown,
 * no muscle is called low, since the unknown one may train it.
 */
export function programChecks(
  slots: readonly CheckedSlot[],
  exerciseOf: (exerciseId: string) => CheckedExercise | null,
  targets: ActiveTargets,
): { hardSets: MuscleProjection[]; insights: Insight[] } {
  const known = slots.flatMap((slot) => {
    const exercise = exerciseOf(slot.exerciseId);
    return exercise ? [{ slot, exercise }] : [];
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
    return { muscle, sets: count, text: insight?.text ?? `${muscle}: ${hardSetsFound(count, "a week", targets)}`, insight };
  });

  const insights = known.flatMap(({ slot, exercise }) => {
    // In a Superset the other Exercises are done between two sets of one, so its rest is not the rest the range is for.
    const restCounts = slot.supersetId === null && slot.sets > 1;
    const rest = restCounts ? restInsight(exercise.name, slot.restSeconds, targets) : null;
    return [...(slot.measure === "reps" ? plannedRepInsights(exercise, slot, targets) : []), ...(rest ? [rest] : [])];
  });
  return { hardSets, insights: ordered(insights) };
}
