import { LOAD_TYPES, MOVEMENT_PATTERNS, type EquipmentCategory, type LoadType, type MovementPattern } from "./exercise-enrichment";
import { PULL_UP_BAR } from "./gym-profile";

/** What the user can set on a Custom Exercise or correct on a bundled one. */
export interface ExerciseMetadata {
  name: string;
  movementPattern: MovementPattern;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  /** The library Equipment tag the Exercise is listed under, or null. It names the Exercise in search and filters only. */
  equipment: string | null;
  /** Gym Profile Equipment tags the Exercise needs, sorted; any one required bar satisfies its bar. Empty when it needs none. */
  requiredEquipment: string[];
  loadType: LoadType;
  unilateral: boolean;
  notes: string;
}

/** The library Equipment tags that belong to each Equipment category; bodyweight needs no tag. */
export const EQUIPMENT_CATEGORY_TAGS: Partial<Record<EquipmentCategory, readonly string[]>> = {
  barbell: ["barbell", "e-z curl bar"],
  dumbbell: ["dumbbell"],
  kettlebell: ["kettlebells"],
  machine: ["machine"],
  cable: ["cable"],
  band: ["bands"],
  ball: ["medicine ball", "exercise ball"],
  other: ["other", "foam roll"],
  "pull-up bar": [PULL_UP_BAR],
};

const BAR_TAGS = EQUIPMENT_CATEGORY_TAGS.barbell!;
/** A Gym Profile tag that needs nothing: an Exercise listed as body only needs no Equipment. */
const BODY_ONLY = "body only";

/** The Equipment category an Exercise listing only this Equipment tag needs. */
export function equipmentCategoriesFor(tag: string | null): EquipmentCategory[] {
  if (tag === null || tag === "body only") return ["bodyweight"];
  const entry = Object.entries(EQUIPMENT_CATEGORY_TAGS).find(([, tags]) => tags.includes(tag));
  return [entry ? (entry[0] as EquipmentCategory) : "other"];
}

/** The tags as a requirement: sorted, each once. */
export function requirementOf(tags: readonly string[]): string[] {
  return [...new Set(tags)].sort();
}

interface EnrichedEquipment {
  equipment: string | null;
  equipmentCategories?: readonly EquipmentCategory[] | readonly string[];
  barTags?: readonly string[];
}

/**
 * The Gym Profile tags a bundled Exercise needs, from its enrichment: per Equipment category its listed tag when that tag
 * belongs to it, else the category's first tag; its bar tags for the barbell category. Without enrichment, its listed tag as a
 * Gym Profile lists it.
 */
export function requiredEquipmentOf(e: EnrichedEquipment): string[] {
  const categories = e.equipmentCategories ?? [];
  if (categories.length === 0) return requirementOf(e.equipment ? [e.equipment] : []);
  return requirementOf(
    categories.flatMap((c) => {
      const tags = EQUIPMENT_CATEGORY_TAGS[c as EquipmentCategory];
      if (!tags) return [];
      const own = e.equipment && tags.includes(e.equipment) ? e.equipment : tags[0];
      // Stryker disable next-line ArrayDeclaration,ConditionalExpression: every category has a tag, so own is never undefined
      return c === "barbell" && e.barTags ? e.barTags : own === undefined ? [] : [own];
    }),
  );
}

/** Whether a Gym Profile with this Equipment provides every required tag, with any one of the required bars. */
export function meetsRequirement(profileEquipment: readonly string[], required: readonly string[]): boolean {
  const bars = required.filter((t) => BAR_TAGS.includes(t));
  return (
    required.every((t) => BAR_TAGS.includes(t) || profileEquipment.includes(t)) &&
    (bars.length === 0 || bars.some((t) => profileEquipment.includes(t)))
  );
}

/**
 * Whether a Gym Profile supports an Exercise: it has everything the Exercise's effective requirement needs, whatever Equipment
 * the Exercise is listed under. The library and Alternatives both decide eligibility by this rule.
 */
export function supportsExercise(
  profile: { equipment: readonly string[] },
  exercise: EnrichedEquipment & { requiredEquipment?: readonly string[] },
): boolean {
  return meetsRequirement(profile.equipment, exercise.requiredEquipment ?? requiredEquipmentOf(exercise));
}

/** The Equipment categories a requirement covers; bodyweight when it needs nothing. */
export function categoriesOfRequirement(required: readonly string[]): EquipmentCategory[] {
  const categories = [...new Set(required.flatMap(equipmentCategoriesFor))].filter((c) => c !== "bodyweight").sort();
  return categories.length > 0 ? categories : ["bodyweight"];
}

/**
 * Lists the Exercise under `tag`. Its requirement swaps the old listed tag for the new one and keeps every other requirement.
 * Reselecting the tag it is already listed under changes nothing.
 */
export function withListedEquipment<T extends ExerciseMetadata>(m: T, tag: string | null): T {
  if (tag === m.equipment) return m;
  const required = new Set(m.requiredEquipment);
  // Stryker disable next-line ConditionalExpression: the set never has null, so a null tag enters the branch either way
  if (tag === null || !required.has(tag)) {
    // Stryker disable next-line ConditionalExpression: deleting null from the set does nothing
    if (m.equipment !== null) required.delete(m.equipment);
    if (tag !== null && tag !== BODY_ONLY) required.add(tag);
  }
  return { ...m, equipment: tag, requiredEquipment: requirementOf([...required]) };
}

export function metadataProblems(m: ExerciseMetadata): string[] {
  const problems: string[] = [];
  if (!m.name.trim()) problems.push("no name");
  if (!MOVEMENT_PATTERNS.includes(m.movementPattern)) problems.push(`unknown movement pattern: ${m.movementPattern}`);
  if (!LOAD_TYPES.includes(m.loadType)) problems.push(`unknown load type: ${m.loadType}`);
  if (m.primaryMuscles.length === 0) problems.push("no primary muscle");
  return problems;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields of `edited` that differ from `original`. */
export function metadataChanges(original: ExerciseMetadata, edited: ExerciseMetadata): Partial<ExerciseMetadata> {
  const keys = Object.keys(edited) as (keyof ExerciseMetadata)[];
  return Object.fromEntries(keys.filter((k) => !same(original[k], edited[k])).map((k) => [k, edited[k]]));
}

interface WithEquipment extends EnrichedEquipment {
  equipmentCategories: readonly EquipmentCategory[];
  requiredEquipment?: readonly string[];
}

/**
 * The Exercise with `changes` applied, carrying its effective `requiredEquipment`: the changed requirement, else the one it had.
 * A changed requirement replaces the Equipment categories and bar tags it was derived from; the listed tag alone changes nothing it needs.
 */
export function applyMetadata<T extends WithEquipment>(
  exercise: T,
  changes: Partial<ExerciseMetadata>,
): T & { requiredEquipment: string[] } {
  const requiredEquipment = [...(changes.requiredEquipment ?? exercise.requiredEquipment ?? requiredEquipmentOf(exercise))];
  const result = { ...exercise, ...changes, requiredEquipment };
  if (changes.requiredEquipment === undefined) return result;
  delete result.barTags;
  return { ...result, equipmentCategories: categoriesOfRequirement(requiredEquipment) };
}
