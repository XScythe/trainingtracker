import type { LoadType } from "../domain/exercise-enrichment";
import type { NewPersonalRecord } from "../domain/personal-records";
import { isHardSet } from "../domain/progression";
import type { ReportSetLog, Verdict } from "../domain/session-report";
import {
  distanceUnitFor,
  formatDistance,
  formatDistanceAmount,
  formatVolume,
  formatWeight,
  kg,
  km,
  type Kg,
  type WeightUnit,
} from "../domain/units";
import type { Figure } from "./FigureRow";
import { LOAD_SIGN } from "./SetPrescriptionForm";

/** What the load Personal Record is called; time-held and distance Exercises have none. */
export const LOAD_RECORD_LABEL: Partial<Record<LoadType, string>> = {
  external: "Heaviest load",
  bodyweight: "Heaviest added load",
  assisted: "Least assistance",
};

const kgText = (weight: Kg, unit: WeightUnit) => `${formatWeight(weight, unit)} ${unit}`;

/** A load as logged, e.g. "60 kg", "+10 kg" added to the body weight or "−20 kg" of assistance. */
export const loadText = (load: Kg, loadType: LoadType, unit: WeightUnit) => `${LOAD_SIGN[loadType] ?? ""}${kgText(load, unit)}`;

export const repsText = (reps: number) => `${reps} ${reps === 1 ? "rep" : "reps"}`;

/** What the load of a Load Type is called; a distance has none. */
export const LOAD_NAME: Partial<Record<LoadType, string>> = {
  external: "Load",
  bodyweight: "Added load",
  assisted: "Assistance",
  time: "Load",
};

/** One new Personal Record as the user reads it, e.g. "Heaviest load: 62.5 kg, was 60 kg". */
export function recordText(record: NewPersonalRecord, loadType: LoadType, unit: WeightUnit): string {
  const text = (label: string, now: string, was: string) => `${label}: ${now}, was ${was}`;
  switch (record.kind) {
    case "load":
      return text(LOAD_RECORD_LABEL[loadType] ?? "", kgText(record.loadKg, unit), kgText(record.previousKg, unit));
    case "reps":
      return text(`Most reps at ${loadText(record.loadKg, loadType, unit)}`, repsText(record.reps), String(record.previousReps));
    case "estimated-1rm":
      return text("Estimated 1RM", kgText(record.kg, unit), kgText(record.previousKg, unit));
    case "volume":
      return text("Session volume", `${formatVolume(record.kg, unit)} ${unit}`, `${formatVolume(record.previousKg, unit)} ${unit}`);
    case "hold":
      return text("Longest hold", `${record.seconds} s`, `${record.previousSeconds} s`);
    case "distance":
      return text("Longest distance", formatDistance(record.km, unit), formatDistance(record.previousKm, unit));
  }
}

/** A difference too small to show is none. */
const shownChange = (text: string) => (text === "0" ? undefined : text);

/**
 * How much a figure changed, for beside the arrow that says better or worse. The arrow says which way too, so there is a sign only
 * where the two part: less assistance is better.
 */
export function changeText(by: number, verdict: Verdict, format: (amount: number) => string): string | undefined {
  if (verdict === "same") return undefined;
  const change = shownChange(format(Math.abs(by)));
  if (change === undefined || by > 0 === (verdict === "better")) return change;
  return `${by < 0 ? "−" : "+"}${change}`;
}

/** One new Personal Record for a report's grid, by a short name: the card it stands on says that it is a record. */
export function recordFigure(record: NewPersonalRecord, loadType: LoadType, unit: WeightUnit): Figure {
  const weight = (label: string, now: Kg, was: Kg, format = formatWeight): Figure => ({
    label,
    unit,
    value: format(now, unit),
    change: changeText(now - was, "better", (by) => format(kg(by), unit)),
    verdict: "better",
    text: recordText(record, loadType, unit),
  });
  const count = (label: string, now: number, was: number): Figure => ({
    label,
    value: String(now),
    change: String(now - was),
    verdict: "better",
    text: recordText(record, loadType, unit),
  });
  switch (record.kind) {
    case "load":
      return weight(LOAD_NAME[loadType] ?? "Load", record.loadKg, record.previousKg);
    case "reps":
      return count(`Reps at ${loadText(record.loadKg, loadType, unit)}`, record.reps, record.previousReps);
    case "estimated-1rm":
      return weight("Estimated 1RM", record.kg, record.previousKg);
    case "volume":
      return weight("Volume", record.kg, record.previousKg, formatVolume);
    case "hold":
      return count("Seconds", record.seconds, record.previousSeconds);
    case "distance":
      return {
        label: "Distance",
        unit: distanceUnitFor(unit),
        value: formatDistanceAmount(record.km, unit),
        change: changeText(record.km - record.previousKm, "better", (by) => formatDistanceAmount(km(by), unit)),
        verdict: "better",
        text: recordText(record, loadType, unit),
      };
  }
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
