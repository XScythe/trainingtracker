import { LOAD_TYPES, MOVEMENT_PATTERNS, type EquipmentCategory, type LoadType, type MovementPattern } from "./exercise-enrichment";
import { PULL_UP_BAR } from "./gym-profile";

/** What the user can set on a Custom Exercise or correct on a bundled one. */
export interface ExerciseMetadata {
  name: string;
  movementPattern: MovementPattern;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  /** A library Equipment tag, as Gym Profiles list them, or null when the Exercise needs none. */
  equipment: string | null;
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

/** The Equipment category an Exercise listing only this Equipment tag needs. */
export function equipmentCategoriesFor(tag: string | null): EquipmentCategory[] {
  if (tag === null || tag === "body only") return ["bodyweight"];
  const entry = Object.entries(EQUIPMENT_CATEGORY_TAGS).find(([, tags]) => tags.includes(tag));
  return [entry ? (entry[0] as EquipmentCategory) : "other"];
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

interface WithEquipment {
  equipment: string | null;
  equipmentCategories: readonly EquipmentCategory[];
  barTags?: readonly string[];
}

/** The Exercise with `changes` applied; changed Equipment replaces its Equipment categories and bar tags. */
export function applyMetadata<T extends WithEquipment>(exercise: T, changes: Partial<ExerciseMetadata>): T {
  const result = { ...exercise, ...changes };
  if (changes.equipment === undefined || changes.equipment === exercise.equipment) return result;
  delete result.barTags;
  return { ...result, equipmentCategories: equipmentCategoriesFor(changes.equipment) };
}
