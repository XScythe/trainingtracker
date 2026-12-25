import type { LoadType } from "../domain/exercise-enrichment";
import type { NewPersonalRecord } from "../domain/personal-records";
import { isHardSet } from "../domain/progression";
import type { ReportSetLog } from "../domain/session-report";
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

/** What the load of a Load Type is called; a distance has none. */
export const LOAD_NAME: Partial<Record<LoadType, string>> = {
  external: "Load",
  bodyweight: "Added load",
  assisted: "Assistance",
  time: "Load",
};

/** One new Personal Record in its parts, to be set in columns. */
export function recordParts(record: NewPersonalRecord, loadType: LoadType, unit: WeightUnit): { label: string; now: string; was: string } {
  switch (record.kind) {
    case "load":
      return { label: LOAD_RECORD_LABEL[loadType] ?? "", now: kgText(record.loadKg, unit), was: kgText(record.previousKg, unit) };
    case "reps":
      return {
        label: `Most reps at ${loadText(record.loadKg, loadType, unit)}`,
        now: repsText(record.reps),
        was: String(record.previousReps),
      };
    case "estimated-1rm":
      return { label: "Estimated 1RM", now: kgText(record.kg, unit), was: kgText(record.previousKg, unit) };
    case "volume":
      return { label: "Session volume", now: kgText(record.kg, unit), was: kgText(record.previousKg, unit) };
    case "hold":
      return { label: "Longest hold", now: `${record.seconds} s`, was: `${record.previousSeconds} s` };
    case "distance":
      return { label: "Longest distance", now: formatDistance(record.km, unit), was: formatDistance(record.previousKm, unit) };
  }
}

/** One new Personal Record as the user reads it, e.g. "Heaviest load: 62.5 kg, was 60 kg". */
export function recordText(record: NewPersonalRecord, loadType: LoadType, unit: WeightUnit): string {
  const { label, now, was } = recordParts(record, loadType, unit);
  return `${label}: ${now}, was ${was}`;
}

/** The Hard Sets of an Exercise on one line, each load once: "60 kg × 8 · 8 · 7, 55 kg × 9", "12 · 10 reps", "45 · 40 s". */
export function hardSetsText(logs: readonly ReportSetLog[], loadType: LoadType, unit: WeightUnit): string {
  const runs: { load: string; amounts: string[]; measured: string }[] = [];
  for (const log of logs.filter(isHardSet)) {
    const load = log.loadKg === null ? "" : loadText(log.loadKg, loadType, unit);
    const amount = log.measure === "km" ? formatDistance(log.amount, unit) : String(log.amount);
    const last = runs.at(-1);
    if (last && last.load === load) last.amounts.push(amount);
    else runs.push({ load, amounts: [amount], measured: { reps: " reps", seconds: " s", km: "" }[log.measure] });
  }
  return runs
    .map(({ load, amounts, measured }) => {
      const done = amounts.join(" · ");
      // Beside a load a bare number is read as reps, as in the set table.
      return load ? `${load} × ${done}${measured === " reps" ? "" : measured}` : `${done}${measured}`;
    })
    .join(", ");
}
