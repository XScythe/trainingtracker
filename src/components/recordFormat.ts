import type { LoadType } from "../domain/exercise-enrichment";
import { formatWeight, type Kg, type WeightUnit } from "../domain/units";
import { LOAD_SIGN } from "./SetPrescriptionForm";

/** What the load Personal Record is called; time-held and distance Exercises have none. */
export const LOAD_RECORD_LABEL: Partial<Record<LoadType, string>> = {
  external: "Heaviest load",
  bodyweight: "Heaviest added load",
  assisted: "Least assistance",
};

export const kgText = (kg: Kg, unit: WeightUnit) => `${formatWeight(kg, unit)} ${unit}`;

/** A load as logged, e.g. "60 kg", "+10 kg" added to the body weight or "−20 kg" of assistance. */
export const loadText = (kg: Kg, loadType: LoadType, unit: WeightUnit) => `${LOAD_SIGN[loadType] ?? ""}${kgText(kg, unit)}`;

export const repsText = (reps: number) => `${reps} ${reps === 1 ? "rep" : "reps"}`;
