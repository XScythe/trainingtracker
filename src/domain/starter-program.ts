import type { LoadType, MovementPattern } from "./exercise-enrichment";
import { supportsExercise } from "./exercise-metadata";
import { activeTargets, type TrainingExperience } from "./goal-profile-targets";
import type { GymProfileSettings } from "./gym-profile";
import type { GoalProfile } from "./program";
import { defaultSetPrescription, type SetPrescription } from "./set-prescription";
import { MAJOR_MUSCLES, TEMPLATES_BY_TRAINING_DAYS, type MajorMuscle } from "./starter-program-data";

/** How many days a week the user can ask a Starter Program for. */
export const TRAINING_DAYS = [2, 3, 4, 5] as const;

export type TrainingDays = (typeof TRAINING_DAYS)[number];

export interface StarterExercise {
  id: string;
  name: string;
  equipment: string | null;
  equipmentCategories?: readonly string[];
  barTags?: readonly string[];
  requiredEquipment?: readonly string[];
  primaryMuscles: readonly string[];
  category: string;
  level: string | null;
  movementPattern: MovementPattern;
  loadType: LoadType;
  excluded: boolean;
}

export interface StarterProgramInput {
  goalProfile: GoalProfile;
  trainingExperience: TrainingExperience;
  trainingDays: TrainingDays;
  gymProfile: Pick<GymProfileSettings, "equipment">;
  exercises: readonly StarterExercise[];
}

export interface StarterSlot {
  exerciseId: string;
  exerciseName: string;
  loadType: LoadType;
  prescription: SetPrescription;
}

export interface StarterProgram {
  name: string;
  goalProfile: GoalProfile;
  /** In rotation order, one per training day. */
  workoutTemplates: { name: string; slots: StarterSlot[] }[];
  /** The major muscles no Exercise the Gym Profile supports has as prime mover. */
  missingMuscles: MajorMuscle[];
}

/** A muscle's sets on a day are at least two, and three from nine sets a week on where three days train it. */
const SETS_PER_DAY_FOR_ANOTHER_DAY = 3;
const FEWEST_DAYS = 2;
/** A muscle alternates between this many Exercises, so a week repeats them and progress on each shows. */
const EXERCISES_PER_MUSCLE = 2;

const LEVELS = ["beginner", "intermediate", "expert"];

/** Whether an Exercise's sets are Hard Sets worth prescribing: not a stretch, a drill or cardio. */
const trainsStrength = (e: StarterExercise) =>
  (e.category === "strength" || e.category === "powerlifting") &&
  e.movementPattern !== "cardio" &&
  e.movementPattern !== "mobility" &&
  e.loadType !== "distance";

/**
 * The Exercises to train a muscle with: the preferred ones the Gym Profile supports, else whatever else it supports,
 * the easiest first. Never an Excluded Exercise.
 */
function exercisesFor(muscle: (typeof MAJOR_MUSCLES)[number], supported: ReadonlyMap<string, StarterExercise>): StarterExercise[] {
  const trains = (e: StarterExercise) => e.primaryMuscles.some((m) => (muscle.muscles as readonly string[]).includes(m));
  const preferred = muscle.preferred.flatMap((id) => {
    const exercise = supported.get(id);
    return exercise && trains(exercise) ? [exercise] : [];
  });
  if (preferred.length > 0) return preferred;
  const level = (e: StarterExercise) => LEVELS.indexOf(e.level ?? "expert");
  return [...supported.values()]
    .filter((e) => trains(e) && trainsStrength(e))
    .sort((a, b) => level(a) - level(b) || (a.id < b.id ? -1 : 1));
}

/**
 * A muscle's weekly sets over the Workout Templates that train it, as `[template index, sets]` in week order. Where
 * fewer of them are needed than train it, which ones turns with the muscle's place in `MAJOR_MUSCLES`, so that the
 * Sessions stay alike in length.
 */
function spread(sets: number, templates: readonly number[], turn: number): [template: number, sets: number][] {
  const days = Math.min(templates.length, Math.max(FEWEST_DAYS, Math.floor(sets / SETS_PER_DAY_FOR_ANOTHER_DAY)));
  const used = Array.from({ length: days }, (_, i) => templates[(turn + i) % templates.length]!).sort((a, b) => a - b);
  return used.map((template, i) => [template, Math.floor(sets / days) + (i < sets % days ? 1 : 0)]);
}

/**
 * The Program suggested at onboarding: one Workout Template per training day, each major muscle trained with the fewest
 * weekly Hard Sets of the Goal Profile's range for the Training Experience, on Exercises the Gym Profile supports, with
 * the Goal Profile's rep range and rest. The same inputs always give the same Starter Program.
 */
export function starterProgram({
  goalProfile,
  trainingExperience,
  trainingDays,
  gymProfile,
  exercises,
}: StarterProgramInput): StarterProgram {
  const supported = new Map(exercises.filter((e) => !e.excluded && supportsExercise(gymProfile, e)).map((e) => [e.id, e]));
  const outlines = TEMPLATES_BY_TRAINING_DAYS[trainingDays];
  const workoutTemplates = outlines.map((outline): StarterProgram["workoutTemplates"][number] => ({ name: outline.name, slots: [] }));
  const { min: weeklySets } = activeTargets(goalProfile, trainingExperience).hardSetsPerMusclePerWeek;
  const missingMuscles: MajorMuscle[] = [];

  for (const [turn, muscle] of MAJOR_MUSCLES.entries()) {
    const choices = exercisesFor(muscle, supported).slice(0, EXERCISES_PER_MUSCLE);
    if (choices.length === 0) {
      missingMuscles.push(muscle.name);
      continue;
    }
    const training = outlines.flatMap((outline, i) => (outline.trains.includes(muscle.name) ? [i] : []));
    for (const [nth, [template, sets]] of spread(weeklySets, training, turn).entries()) {
      const exercise = choices[nth % choices.length]!;
      workoutTemplates[template]!.slots.push({
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        loadType: exercise.loadType,
        prescription: { ...defaultSetPrescription(goalProfile, exercise.loadType, trainingExperience), sets },
      });
    }
  }
  return { name: "Starter Program", goalProfile, workoutTemplates, missingMuscles };
}
