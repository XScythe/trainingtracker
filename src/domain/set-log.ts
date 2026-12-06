import type { Measure } from "./set-prescription";

/** The role of a Set Log; only working, drop and failure sets are Hard Sets. */
export const SET_TYPES = ["warm-up", "working", "drop", "failure"] as const;

export type SetType = (typeof SET_TYPES)[number];

function isSetType(value: unknown): value is SetType {
  return (SET_TYPES as readonly unknown[]).includes(value);
}

/** One performed set as recorded: what it counted (reps, seconds or km), the load in kg, Set Type and optional RIR. */
export interface SetLogInput {
  setType: SetType;
  measure: Measure;
  /** Reps, seconds or km, by `measure`. */
  amount: number;
  /** External load, added load or assistance in kg, by the Exercise's Load Type; null when none was used. */
  loadKg: number | null;
  /** Reps in reserve, 0-5; null when not recorded. */
  rir: number | null;
}

const isWhole = (n: number, from: number) => Number.isInteger(n) && n >= from;

/** Why a Set Log cannot be recorded; empty when it can. */
export function setLogProblems(s: SetLogInput): string[] {
  const problems: string[] = [];
  if (!isSetType(s.setType)) problems.push(`unknown Set Type: ${String(s.setType)}`);
  if (s.measure === "km") {
    if (!(s.amount > 0)) problems.push("km must be above 0");
  } else if (!isWhole(s.amount, 1)) {
    problems.push(`${s.measure} must be a whole number from 1`);
  }
  if (s.loadKg !== null && !(s.loadKg >= 0)) problems.push("load must be 0 or more");
  if (s.rir !== null && !(isWhole(s.rir, 0) && s.rir <= 5)) problems.push("RIR must be a whole number from 0 to 5");
  return problems;
}
