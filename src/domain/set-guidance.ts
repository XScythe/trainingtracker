import { GOAL_PROFILE_TARGETS, type TrainingExperience } from "./goal-profile-targets";
import type { LoadType } from "./exercise-enrichment";
import type { GoalProfile } from "./program";
import { EASY_RIR_MARGIN } from "./progression";
import type { SetLogInput } from "./set-log";
import type { SetPrescription } from "./set-prescription";

/**
 * Set Guidance: what to do in the next set, from how many reps the user says were left in the last one. That a load picked by RIR
 * trains strength as well as one planned ahead is Hickmott 2022. People new to lifting guess several reps too few (Steele 2017), so
 * a low RIR alone never asks for less: only a set that missed its range does. The steps themselves are editorial. The sources
 * are in `docs/research/effort-guidance.md`.
 */
export type SetGuidance =
  /** Too light: the top of the range with reps to spare. */
  | { kind: "heavier" }
  /** Too heavy: short of the range with nothing left. */
  | { kind: "lighter" }
  /** Reps to spare inside the range, or with no load to raise. */
  | { kind: "more-reps"; amount: number }
  /** Nothing left where the plan keeps some. */
  | { kind: "limit"; targetRir: number }
  | { kind: "same" };

/** The RIR sets are to end with. */
export interface RirAim {
  /** The fewest reps to leave. */
  least: number;
  /** The most a set can leave and still be hard enough to go by; from `EASY_RIR_MARGIN` more it was light. */
  most: number;
}

/**
 * The aim of a Set Prescription: its own RIR, else the Goal Profile's range for the Training Experience, whose upper end is where a set
 * starts to be light. Null without either.
 */
export function rirAimOf(prescription: SetPrescription, goal: GoalProfile | null, experience: TrainingExperience): RirAim | null {
  if (prescription.rir !== null) return { least: prescription.rir, most: prescription.rir };
  if (goal === null) return null;
  const [least, top] = GOAL_PROFILE_TARGETS[goal].rir.range[experience];
  return { least, most: Math.max(least, top - EASY_RIR_MARGIN) };
}

/** Null where RIR says nothing about the next set: none was given, or the set is a warm-up, a drop or failure set, or not counted in reps. */
export function setGuidance(
  set: Pick<SetLogInput, "setType" | "rir" | "measure" | "amount" | "loadKg">,
  loadType: LoadType,
  prescription: SetPrescription | null,
  aim: RirAim | null,
): SetGuidance | null {
  const { rir, amount } = set;
  if (rir === null || aim === null || prescription === null) return null;
  if (set.setType !== "working" || set.measure !== "reps" || prescription.measure !== "reps") return null;
  const canChangeLoad = loadType === "external" && set.loadKg !== null && set.loadKg > 0;
  if (rir >= aim.most + EASY_RIR_MARGIN) {
    const spare = rir - aim.most;
    if (amount < prescription.max) return { kind: "more-reps", amount: Math.min(prescription.max, amount + spare) };
    return canChangeLoad ? { kind: "heavier" } : { kind: "more-reps", amount: amount + spare };
  }
  if (rir === 0 && amount < prescription.min && canChangeLoad) return { kind: "lighter" };
  if (rir === 0 && aim.least > 0) return { kind: "limit", targetRir: aim.least };
  return { kind: "same" };
}
