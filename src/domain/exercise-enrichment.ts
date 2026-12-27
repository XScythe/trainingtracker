export const MOVEMENT_PATTERNS = [
  "horizontal push",
  "horizontal pull",
  "vertical push",
  "vertical pull",
  "squat",
  "hinge",
  "lunge",
  "carry",
  "rotation",
  "anti-rotation",
  "isolation",
  "cardio",
  "mobility",
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

const EQUIPMENT_CATEGORIES = [
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "cable",
  "bodyweight",
  "band",
  "ball",
  "pull-up bar",
  "other",
] as const;
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];

export const LOAD_TYPES = ["external", "bodyweight", "assisted", "time", "distance"] as const;
export type LoadType = (typeof LOAD_TYPES)[number];

export interface ExerciseEnrichment {
  movementPattern: MovementPattern;
  equipmentCategories: EquipmentCategory[];
  /** Gym Profile Equipment tags that each satisfy the barbell category, when they differ from the listed equipment tag. */
  barTags?: string[];
  loadType: LoadType;
  unilateral: boolean;
  /** One set takes the sides in turn and counts every rep of both, as heel touchers do. */
  alternating?: boolean;
  /** The part of the body weight a rep moves, where it is not the usual one of its Movement Pattern (`body-weight-share`). */
  bodyWeightShare?: number;
  cues: string[];
}

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

export function enrichmentProblems(e: Partial<ExerciseEnrichment> | undefined): string[] {
  if (!e) return ["missing enrichment"];
  const problems: string[] = [];
  if (!isOneOf(MOVEMENT_PATTERNS, e.movementPattern)) problems.push(`unknown movement pattern: ${e.movementPattern}`);
  if (!Array.isArray(e.equipmentCategories) || e.equipmentCategories.length === 0) problems.push("no equipment categories");
  else for (const c of e.equipmentCategories) if (!isOneOf(EQUIPMENT_CATEGORIES, c)) problems.push(`unknown equipment category: ${c}`);
  if (!isOneOf(LOAD_TYPES, e.loadType)) problems.push(`unknown load type: ${e.loadType}`);
  if (typeof e.unilateral !== "boolean") problems.push("missing unilateral flag");
  if (e.bodyWeightShare !== undefined && !(e.bodyWeightShare >= 0 && e.bodyWeightShare <= 1))
    problems.push("body weight share not from 0 to 1");
  if (!Array.isArray(e.cues) || e.cues.length === 0) problems.push("no cues");
  return problems;
}
