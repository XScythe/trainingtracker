import { displayToKg, shownWeight, type WeightUnit } from "./units";

/**
 * The load a Session helper works toward: none given, one that isn't a load, or a load: `kg` as stored and `shown`, the number
 * the user reads in their unit (what they typed, or the Set Prescription's load to one decimal as the card shows it).
 */
export type HelperTarget = { kind: "none" } | { kind: "invalid" } | { kind: "load"; kg: number; shown: number };

/**
 * The target of the plate calculator and the warm-up generator for a Session Exercise: the load typed in its field in the
 * user's `unit`, else, while the field is blank, the Set Prescription's load. A typed value always wins, 0 included; one that
 * isn't a load (text, negative, not finite) is invalid and never falls back to the prescription.
 */
export function helperTarget(typed: string, unit: WeightUnit, prescriptionKg: number | null): HelperTarget {
  if (typed.trim() === "") {
    // Stryker disable next-line ConditionalExpression: null is not finite, so the next test says the same
    if (prescriptionKg === null || !Number.isFinite(prescriptionKg) || prescriptionKg < 0) return { kind: "none" };
    return { kind: "load", kg: prescriptionKg, shown: shownWeight(prescriptionKg, unit) };
  }
  const value = Number(typed);
  return Number.isFinite(value) && value >= 0 ? { kind: "load", kg: displayToKg(value, unit), shown: value } : { kind: "invalid" };
}
