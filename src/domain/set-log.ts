import type { LoadType } from "./exercise-enrichment";
import type { Measure } from "./set-prescription";
import type { DistanceUnit, Kg } from "./units";

/** The role of a Set Log; only working, drop and failure sets are Hard Sets. */
export const SET_TYPES = ["warm-up", "working", "drop", "failure"] as const;

export type SetType = (typeof SET_TYPES)[number];

function isSetType(value: unknown): value is SetType {
  return (SET_TYPES as readonly unknown[]).includes(value);
}

/** Which side of the body a unilateral Exercise's set was done on. */
export const SIDES = ["left", "right"] as const;

export type Side = (typeof SIDES)[number];

function isSide(value: unknown): value is Side {
  return (SIDES as readonly unknown[]).includes(value);
}

/** One performed set as recorded: what it counted (reps, seconds or km), the load in kg, Set Type and optional RIR. */
export interface SetLogInput {
  setType: SetType;
  measure: Measure;
  /** Reps, seconds or km, by `measure`; a plain number, since its unit is not fixed. `km` makes a distance of one in km. */
  amount: number;
  /** External load, added load or assistance in kg, by the Exercise's Load Type; null when none was used, never for external weight. */
  loadKg: Kg | null;
  /** Reps in reserve, 0-5; null when not recorded. */
  rir: number | null;
  /** The side a unilateral Exercise's set was done on, with its own amount and load; null for any other Exercise. */
  side: Side | null;
}

const isWhole = (n: number, from: number) => Number.isInteger(n) && n >= from;

/**
 * Why a Set Log cannot be recorded for an Exercise of `loadType`; empty when it can. An external-weight
 * set needs its load (0 included); the other Load Types may have none. A unilateral Exercise's set needs a
 * side, and no other Exercise's has one. A distance problem names `distanceUnit`, the unit the user types it in.
 */
export function setLogProblems(s: SetLogInput, loadType: LoadType, unilateral = false, distanceUnit: DistanceUnit = "km"): string[] {
  const problems: string[] = [];
  if (!isSetType(s.setType)) problems.push(`unknown Set Type: ${String(s.setType)}`);
  if (s.measure === "km") {
    if (!(s.amount > 0)) problems.push(`${distanceUnit} must be above 0`);
  } else if (!isWhole(s.amount, 1)) {
    problems.push(`${s.measure} must be a whole number from 1`);
  }
  if (s.loadKg === null) {
    if (loadType === "external") problems.push("load is required");
  } else if (!(s.loadKg >= 0)) {
    problems.push("load must be 0 or more");
  }
  if (unilateral) {
    if (!isSide(s.side)) problems.push("side is required: left or right");
  } else if (s.side !== null) {
    problems.push("side is only for a unilateral Exercise");
  }
  if (s.rir !== null && !(isWhole(s.rir, 0) && s.rir <= 5)) problems.push("RIR must be a whole number from 0 to 5");
  return problems;
}
