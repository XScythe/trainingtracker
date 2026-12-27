import type { MovementPattern } from "./exercise-enrichment";
import { kg, type Kg } from "./units";

/**
 * The part of the body weight that a rep of a bodyweight or assisted Exercise moves. Counting all of it made a set of 20 crunches worth more
 * volume than a heavy squat.
 *
 * - Hanging and pressing overhead leave nothing on the floor: all of it.
 * - Push-ups: 64% with the feet on the floor, 41–55% with the hands raised, 70–74% with the feet raised [Ebben 2011, "Kinetic analysis of
 *   several variations of push-ups", J Strength Cond Res 25(10)].
 * - Squats and lunges move all but the shins and feet, about a tenth of the body [segment masses of de Leva 1996, J Biomech 29(9)]; bending at
 *   the hips moves about half of it.
 * - A row under a bar lies between the last two, by how upright it is [editorial].
 * - What works the trunk on the floor, holds and stretches move no weight worth adding to what a barbell does [editorial]: only the
 *   load added to them counts.
 */
const BY_PATTERN: Record<MovementPattern, number> = {
  "vertical pull": 1,
  "vertical push": 1,
  "horizontal push": 0.64,
  "horizontal pull": 0.6,
  squat: 0.9,
  lunge: 0.9,
  hinge: 0.5,
  carry: 0,
  rotation: 0,
  "anti-rotation": 0,
  isolation: 0,
  cardio: 0,
  mobility: 0,
};

/** The share of an Exercise: its own where it is an exception to its Movement Pattern. */
export const bodyWeightShareOf = (exercise: { movementPattern: MovementPattern; bodyWeightShare?: number | undefined }): number =>
  exercise.bodyWeightShare ?? BY_PATTERN[exercise.movementPattern];

/** The body weight an Exercise moves, from the lifter's; null while that is not known. Without a share, all of it. */
export const movedBodyWeightKg = (bodyWeightKg: Kg | null, { bodyWeightShare = 1 }: { bodyWeightShare?: number | undefined }): Kg | null =>
  bodyWeightKg === null ? null : kg(bodyWeightKg * bodyWeightShare);
