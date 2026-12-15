import type { LoadType } from "./exercise-enrichment";
import { supportsExercise } from "./exercise-metadata";
import { activeTargets, type TrainingExperience } from "./goal-profile-targets";
import type { GymProfileSettings } from "./gym-profile";
import type { GoalProfile } from "./program";
import { defaultSetPrescription, type SetPrescription } from "./set-prescription";
import {
  FULL_GYM_EQUIPMENT,
  fullBodyDays,
  MAJOR_MUSCLES,
  NEEDS_FULL_GYM,
  TEMPLATES_BY_TRAINING_DAYS,
  type MajorMuscle,
} from "./starter-program-data";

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
  level: string | null;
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

interface StarterSlot {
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
  /** The major muscles with no choice the user can do with the Gym Profile at their Training Experience. */
  missingMuscles: MajorMuscle[];
}

/** A muscle's sets on a day are at least two, and three from nine sets a week on where three days train it. */
const SETS_PER_DAY_FOR_ANOTHER_DAY = 3;
const FEWEST_DAYS = 2;
/** A muscle alternates between this many Exercises, so a week repeats them and progress on each shows. */
const EXERCISES_PER_MUSCLE = 2;

/** The muscle's choices the user can do, in their order. */
function exercisesFor(muscle: (typeof MAJOR_MUSCLES)[number], usable: ReadonlyMap<string, StarterExercise>): StarterExercise[] {
  return muscle.choices.flatMap((id) => {
    const exercise = usable.get(id);
    return exercise?.primaryMuscles.some((m) => (muscle.muscles as readonly string[]).includes(m)) ? [exercise] : [];
  });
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
 * weekly Hard Sets of the Goal Profile's range for the Training Experience, with the Goal Profile's rep range and rest.
 * It prescribes `MAJOR_MUSCLES`' choices only, never an Excluded one, one whose Equipment or fixtures the Gym Profile
 * lacks, or an expert one to someone not advanced; a muscle left without a choice is listed as missing, and a split with
 * a day left with nothing to train gives way to full body days. The same inputs always give the same Starter Program.
 */
export function starterProgram({
  goalProfile,
  trainingExperience,
  trainingDays,
  gymProfile,
  exercises,
}: StarterProgramInput): StarterProgram {
  const fullGym = FULL_GYM_EQUIPMENT.every((tag) => gymProfile.equipment.includes(tag));
  const usable = new Map(
    exercises
      .filter(
        (e) =>
          !e.excluded &&
          supportsExercise(gymProfile, e) &&
          (fullGym || !NEEDS_FULL_GYM.has(e.id)) &&
          (trainingExperience === "advanced" || e.level !== "expert"),
      )
      .map((e) => [e.id, e]),
  );
  const choicesOf = new Map(MAJOR_MUSCLES.map((muscle) => [muscle.name, exercisesFor(muscle, usable).slice(0, EXERCISES_PER_MUSCLE)]));
  const split = TEMPLATES_BY_TRAINING_DAYS[trainingDays];
  const everyDayTrains = split.every((outline) => outline.trains.some((muscle) => choicesOf.get(muscle)!.length > 0));
  const outlines = everyDayTrains ? split : fullBodyDays(trainingDays);
  const workoutTemplates = outlines.map((outline): StarterProgram["workoutTemplates"][number] => ({ name: outline.name, slots: [] }));
  const { min: weeklySets } = activeTargets(goalProfile, trainingExperience).hardSetsPerMusclePerWeek;
  const missingMuscles: MajorMuscle[] = [];

  for (const [turn, muscle] of MAJOR_MUSCLES.entries()) {
    const choices = choicesOf.get(muscle.name)!;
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
