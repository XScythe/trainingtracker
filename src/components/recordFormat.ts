import type { LoadType } from "../domain/exercise-enrichment";
import type { NewPersonalRecord } from "../domain/personal-records";
import { formatDistance, formatWeight, type Kg, type WeightUnit } from "../domain/units";
import { LOAD_SIGN } from "./SetPrescriptionForm";

/** What the load Personal Record is called; time-held and distance Exercises have none. */
export const LOAD_RECORD_LABEL: Partial<Record<LoadType, string>> = {
  external: "Heaviest load",
  bodyweight: "Heaviest added load",
  assisted: "Least assistance",
};

const kgText = (kg: Kg, unit: WeightUnit) => `${formatWeight(kg, unit)} ${unit}`;

/** A load as logged, e.g. "60 kg", "+10 kg" added to the body weight or "−20 kg" of assistance. */
export const loadText = (kg: Kg, loadType: LoadType, unit: WeightUnit) => `${LOAD_SIGN[loadType] ?? ""}${kgText(kg, unit)}`;

export const repsText = (reps: number) => `${reps} ${reps === 1 ? "rep" : "reps"}`;

/** One new Personal Record as the user reads it, e.g. "Heaviest load: 62.5 kg, was 60 kg". */
export function recordText(record: NewPersonalRecord, loadType: LoadType, unit: WeightUnit): string {
  switch (record.kind) {
    case "load":
      return `${LOAD_RECORD_LABEL[loadType]}: ${kgText(record.loadKg, unit)}, was ${kgText(record.previousKg, unit)}`;
    case "reps":
      return `Most reps at ${loadText(record.loadKg, loadType, unit)}: ${repsText(record.reps)}, was ${record.previousReps}`;
    case "estimated-1rm":
      return `Estimated 1RM: ${kgText(record.kg, unit)}, was ${kgText(record.previousKg, unit)}`;
    case "volume":
      return `Session volume: ${kgText(record.kg, unit)}, was ${kgText(record.previousKg, unit)}`;
    case "hold":
      return `Longest hold: ${record.seconds} s, was ${record.previousSeconds} s`;
    case "distance":
      return `Longest distance: ${formatDistance(record.km, unit)}, was ${formatDistance(record.previousKm, unit)}`;
  }
}
