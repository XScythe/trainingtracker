import type { GymProfileSettings } from "./gym-profile";
import { STAPLE_COUNT, stapleRank } from "./staple-exercises";
import { categoriesOfRequirement, EQUIPMENT_CATEGORY_TAGS, requiredEquipmentOf, supportsExercise } from "./exercise-metadata";

export interface AlternativeCandidate {
  id: string;
  name: string;
  equipment: string | null;
  equipmentCategories?: readonly string[];
  barTags?: readonly string[];
  /** The Gym Profile tags it needs, when known; else derived from its Equipment categories and bar tags. */
  requiredEquipment?: readonly string[];
  /** An Excluded Exercise is never offered as an Alternative, though it still has its own. */
  excluded?: boolean;
  movementPattern: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export interface Alternatives<T> {
  samePattern: T[];
  sameMuscles: T[];
}

const BAR_TAGS = EQUIPMENT_CATEGORY_TAGS.barbell!;

const required = (e: AlternativeCandidate): readonly string[] => e.requiredEquipment ?? requiredEquipmentOf(e);

/** The Equipment categories an Exercise needs; bodyweight needs nothing. */
const equipmentKey = (e: AlternativeCandidate) =>
  // Stryker disable next-line MethodExpression: bodyweight only ever stands alone, and any one key for it compares the same
  categoriesOfRequirement(required(e))
    .filter(
      // Stryker disable next-line StringLiteral: a filter that keeps bodyweight gives it a key of its own, which compares the same
      (c) => c !== "bodyweight",
    )
    .join("+") ||
  // Stryker disable next-line StringLiteral: no other key is empty, so "" stands for bodyweight as well
  "body only";

const overlap = (a: readonly string[], b: readonly string[]) => a.filter((m) => b.includes(m)).length;

/** Gym Profile bar tags that satisfy an Exercise's bar. */
const barsFor = (e: AlternativeCandidate) => required(e).filter((t) => BAR_TAGS.includes(t));

/** Same Equipment categories; a bar on a bench (barbell plus other) is only the same setup when both can use the same bar. */
const sameEquipment = (a: AlternativeCandidate, b: AlternativeCandidate) => {
  const key = equipmentKey(a);
  if (key !== equipmentKey(b)) return false;
  const barOnBench = key.split("+").includes("barbell") && key.split("+").includes("other");
  return !barOnBench || overlap(barsFor(a), barsFor(b)) > 0;
};

/** What being a common Exercise is worth beside the muscles: enough to go before an obscure one that trains the same a little closer. */
const COMMON = 1;
const LEAST_COMMON = 0.5;

/** A treadmill is common and trains the legs, but takes the place of cardio alone. */
function commonness(from: AlternativeCandidate, to: AlternativeCandidate): number {
  const rank = stapleRank(to.id);
  return rank === null || (to.movementPattern === "cardio" && from.movementPattern !== "cardio")
    ? 0
    : COMMON - (COMMON - LEAST_COMMON) * (rank / STAPLE_COUNT);
}

function score(from: AlternativeCandidate, to: AlternativeCandidate): number {
  const primary = overlap(from.primaryMuscles, to.primaryMuscles) / new Set([...from.primaryMuscles, ...to.primaryMuscles]).size;
  const secondary =
    overlap(from.secondaryMuscles, to.secondaryMuscles) / Math.max(1, new Set([...from.secondaryMuscles, ...to.secondaryMuscles]).size);
  return primary * 2 + secondary + commonness(from, to);
}

/** Same Pattern: same Movement Pattern and a shared primary muscle, different Equipment. Same Muscles: other Exercises sharing a primary muscle, any pattern. Same Muscles includes Same Pattern results. Never an Excluded Exercise; supported by the profile, best match first, and of those about alike the common ones. */
export function alternativesFor<T extends AlternativeCandidate>(
  exercise: AlternativeCandidate,
  library: readonly T[],
  profile: Pick<GymProfileSettings, "equipment">,
): Alternatives<T> {
  const ranked = library
    .filter(
      (e) => e.id !== exercise.id && !e.excluded && supportsExercise(profile, e) && overlap(exercise.primaryMuscles, e.primaryMuscles) > 0,
    )
    .map((e) => ({ e, s: score(exercise, e) }))
    .sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name))
    .map(({ e }) => e);
  const isSamePattern = (e: T) => e.movementPattern === exercise.movementPattern && !sameEquipment(e, exercise);
  return { samePattern: ranked.filter(isSamePattern), sameMuscles: ranked };
}
