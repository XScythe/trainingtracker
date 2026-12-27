import type { LoadType } from "./exercise-enrichment";
import { GOAL_PROFILE_TARGETS, type TrainingExperience } from "./goal-profile-targets";
import type { GoalProfile } from "./program";
import { km, type Kg, type Km } from "./units";

/** What one set of an Exercise Slot counts, following its Exercise's Load Type. Stored in seconds and km. */
export type Measure = "reps" | "seconds" | "km";

const MEASURES: readonly Measure[] = ["reps", "seconds", "km"];

/** Numbers that count what `measure` says, under the names `Field`: a distance is `Km`, reps and seconds are plain numbers. */
export type Measured<Field extends string> =
  ({ measure: "km" } & Record<Field, Km>) | ({ measure: Exclude<Measure, "km"> } & Record<Field, number>);

/**
 * `values` as `measure` counts them, so a km one is `Km`. Only for numbers that already count the measure, as `km` is: stored
 * ones, sums of them, and ones typed in km.
 */
export const measured = <Field extends string>(measure: Measure, values: Record<Field, number>) =>
  ({ measure, ...values }) as Measured<Field>;

/** The target for an Exercise Slot: number of sets, a range of reps (or seconds, or km), target RIR and rest. */
export type SetPrescription = SetTargets & Measured<"min" | "max">;

/** The parts of a Set Prescription that mean the same whatever a set counts; `min` and `max` are the range's ends. */
interface SetTargets {
  sets: number;
  /** Target RIR, from 0 to `MAX_RIR`; null when the slot sets none. */
  rir: number | null;
  restSeconds: number;
  /** Optional target load in kg (added or assisted load for bodyweight Exercises); null when the slot sets none. */
  loadKg: Kg | null;
}

export function measureFor(loadType: LoadType): Measure {
  switch (loadType) {
    case "time":
      return "seconds";
    case "distance":
      return "km";
    case "external":
    case "bodyweight":
    case "assisted":
      return "reps";
  }
}

/**
 * Starting ranges for time-held and distance Exercises, which the Goal Profile tables give no
 * numbers for [editorial]: the user edits them per slot.
 */
const NON_REP_DEFAULTS: Record<Exclude<Measure, "reps">, readonly [min: number, max: number]> = {
  seconds: [30, 60],
  km: [km(1), km(2)],
};

/** How many sets an Exercise starts with, and how many are expected of one nobody planned and that was never done. */
export const DEFAULT_SETS = 3;

/** The midpoint of a range of minutes, in seconds, to the nearest 15 s. */
const restFrom = ([min, max]: readonly [number, number]) => Math.round(((min + max) / 2) * 4) * 15;

/**
 * The rep range of Exercises on the floor that only move a part of the body, such as crunches, heel touchers and glute bridges. There
 * is no load to raise once 15 of them are easy, so the reps come close to the user's limit instead; sets of up to about 30 build
 * muscle as well as heavier ones when they do [Schoenfeld 2017a, Lopez 2021]. That it is the same for every Goal Profile is editorial.
 */
const LIGHT_REPS = [15, 30] as const;
/** The same for each side, where a set takes the sides in turn and every rep of both is counted. */
const LIGHT_ALTERNATING_REPS = [30, 60] as const;
const LIGHT_MUSCLES = new Set(["abdominals", "calves", "glutes"]);

/** What tells how many reps suit an Exercise. */
export interface RepsOf {
  loadType: LoadType;
  primaryMuscles: readonly string[];
  requiredEquipment?: readonly string[] | undefined;
  /** A set counts the reps of both sides, taken in turn. */
  alternating?: boolean | undefined;
}

/** Hanging from a bar moves far more, and stays in the Goal Profile's range. */
const isLight = ({ loadType, primaryMuscles, requiredEquipment = [] }: RepsOf) =>
  loadType === "bodyweight" && LIGHT_MUSCLES.has(primaryMuscles[0] ?? "") && !requiredEquipment.includes("pull-up bar");

/** The rep range to plan and to judge an Exercise by: `goal`'s, but for one too light for it. */
export const repRangeFor = (exercise: RepsOf, goal: readonly [min: number, max: number]): readonly [min: number, max: number] =>
  !isLight(exercise) ? goal : exercise.alternating ? LIGHT_ALTERNATING_REPS : LIGHT_REPS;

/** A new Exercise Slot's Set Prescription, as `defaultSetPrescription` with the rep range that suits the Exercise. */
export function startingSetPrescription(goal: GoalProfile, exercise: RepsOf, experience: TrainingExperience): SetPrescription {
  const start = defaultSetPrescription(goal, exercise.loadType, experience);
  if (start.measure !== "reps") return start;
  const [min, max] = repRangeFor(exercise, [start.min, start.max]);
  return { ...start, min, max };
}

/** The Set Prescription a Goal Profile gives a Load Type: its rep range and rest for the Training Experience. */
export function defaultSetPrescription(goal: GoalProfile, loadType: LoadType, experience: TrainingExperience): SetPrescription {
  const targets = GOAL_PROFILE_TARGETS[goal];
  const measure = measureFor(loadType);
  const [min, max] = measure === "reps" ? targets.reps.range[experience] : NON_REP_DEFAULTS[measure];
  const range = measured(measure, { min, max });
  return { sets: DEFAULT_SETS, ...range, rir: null, restSeconds: restFrom(targets.restMinutes.range[experience]), loadKg: null };
}

/** The highest target RIR a Set Prescription can set. */
export const MAX_RIR = 5;

const isWhole = (n: number, from: number) => Number.isInteger(n) && n >= from;

/** Whether `end` can be an end of a range in the measure: a distance is above 0, reps and seconds are whole from 1. */
export const isRangeEnd = (measure: Measure, end: number) => (measure === "km" ? end > 0 : isWhole(end, 1));

/** Why a Set Prescription cannot be saved; empty when it can. */
export function setPrescriptionProblems(p: SetPrescription): string[] {
  if (!MEASURES.includes(p.measure)) return [`unknown measure: ${p.measure}`];
  const problems: string[] = [];
  if (!isWhole(p.sets, 1)) problems.push("sets must be a whole number from 1");
  if (!isRangeEnd(p.measure, p.min) || !isRangeEnd(p.measure, p.max)) {
    problems.push(p.measure === "km" ? "km must be above 0" : `${p.measure} must be whole numbers from 1`);
  }
  if (p.min > p.max) problems.push(`min ${p.measure} must not exceed max ${p.measure}`);
  if (p.rir !== null && !(isWhole(p.rir, 0) && p.rir <= MAX_RIR)) problems.push(`RIR must be a whole number from 0 to ${MAX_RIR}`);
  if (!isWhole(p.restSeconds, 0)) problems.push("rest must be whole seconds from 0");
  if (p.loadKg !== null && !(p.loadKg >= 0)) problems.push("load must be 0 or more");
  return problems;
}

/**
 * A Set Prescription written for one Load Type, as it applies once its Exercise has another. A target
 * keeps its value only while it still means the same thing: the range only in the same measure (a range
 * in a new measure starts again from the Goal Profile), and the load only for the same Load Type, since a
 * target load, an added load and an assistance are different quantities. Sets, RIR and rest carry over.
 *
 * Without a Goal Profile (`null`: the Workout Template or Program it came from is gone) a range in a new
 * measure has nothing to start from, so there is no Set Prescription (`null`); every other case is the same.
 */
export function followLoadType(
  p: SetPrescription,
  writtenFor: LoadType,
  current: LoadType,
  goal: GoalProfile,
  experience: TrainingExperience,
): SetPrescription;
export function followLoadType(
  p: SetPrescription,
  writtenFor: LoadType,
  current: LoadType,
  goal: GoalProfile | null,
  experience: TrainingExperience,
): SetPrescription | null;
export function followLoadType(
  p: SetPrescription,
  writtenFor: LoadType,
  current: LoadType,
  goal: GoalProfile | null,
  experience: TrainingExperience,
): SetPrescription | null {
  if (writtenFor === current) return p;
  const measure = measureFor(current);
  if (measure === measureFor(writtenFor)) return { ...p, loadKg: null };
  if (goal === null) return null;
  const { sets, rir, restSeconds } = p;
  return { ...defaultSetPrescription(goal, current, experience), sets, rir, restSeconds, loadKg: null };
}
