import type { GymProfileSettings } from "./gym-profile";
import { PULL_UP_BAR, supportsExercise } from "./gym-profile";

export interface AlternativeCandidate {
  id: string;
  name: string;
  equipment: string | null;
  equipmentCategories?: readonly string[];
  movementPattern: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export interface Alternatives<T> {
  samePattern: T[];
  sameMuscles: T[];
}

const CATEGORY_TAGS: Record<string, readonly string[]> = {
  barbell: ["barbell", "e-z curl bar"],
  dumbbell: ["dumbbell"],
  kettlebell: ["kettlebells"],
  machine: ["machine"],
  cable: ["cable"],
  band: ["bands"],
  "pull-up bar": [PULL_UP_BAR],
};

const hasRequiredEquipment = (profile: Pick<GymProfileSettings, "equipment">, e: AlternativeCandidate) =>
  supportsExercise(profile, e) &&
  (e.equipmentCategories ?? []).every((c) => !CATEGORY_TAGS[c] || CATEGORY_TAGS[c].some((t) => profile.equipment.includes(t)));

const equipmentKey = (e: AlternativeCandidate) => e.equipment ?? "body only";

const overlap = (a: readonly string[], b: readonly string[]) => a.filter((m) => b.includes(m)).length;

function score(from: AlternativeCandidate, to: AlternativeCandidate): number {
  const primary = overlap(from.primaryMuscles, to.primaryMuscles) / new Set([...from.primaryMuscles, ...to.primaryMuscles]).size;
  const secondary =
    overlap(from.secondaryMuscles, to.secondaryMuscles) / Math.max(1, new Set([...from.secondaryMuscles, ...to.secondaryMuscles]).size);
  return primary * 2 + secondary;
}

/** Same Pattern: same Movement Pattern and a shared primary muscle, different Equipment. Same Muscles: other Exercises sharing a primary muscle, any pattern. Same Muscles includes Same Pattern results. Supported by the profile, best match first. */
export function alternativesFor<T extends AlternativeCandidate>(
  exercise: AlternativeCandidate,
  library: readonly T[],
  profile: Pick<GymProfileSettings, "equipment">,
): Alternatives<T> {
  const ranked = library
    .filter((e) => e.id !== exercise.id && hasRequiredEquipment(profile, e) && overlap(exercise.primaryMuscles, e.primaryMuscles) > 0)
    .map((e) => ({ e, s: score(exercise, e) }))
    .sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name))
    .map(({ e }) => e);
  const isSamePattern = (e: T) => e.movementPattern === exercise.movementPattern && equipmentKey(e) !== equipmentKey(exercise);
  return { samePattern: ranked.filter(isSamePattern), sameMuscles: ranked };
}
