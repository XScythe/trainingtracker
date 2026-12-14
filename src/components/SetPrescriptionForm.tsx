import { Text, View } from "react-native";
import type { ExerciseSlot } from "../data/api";
import type { LoadType } from "../domain/exercise-enrichment";
import { isRangeEnd, MAX_RIR, measured, setPrescriptionProblems, type Measure, type SetPrescription } from "../domain/set-prescription";
import { displayToKg, distanceUnitFor, formatDistanceAmount, formatWeight, typedNumber, type WeightUnit } from "../domain/units";
import { Button } from "./ui/Button";
import { NumberField } from "./ui/NumberField";

export const MEASURE_LABEL: Record<Measure, string> = { reps: "reps", seconds: "s", km: "km" };

/** What a slot's load field is called for its Exercise's Load Type; time-held and distance Exercises have none. */
const LOAD_LABEL: Partial<Record<LoadType, string>> = { external: "Target load", bodyweight: "Added load", assisted: "Assistance" };
export const LOAD_SIGN: Partial<Record<LoadType, string>> = { bodyweight: "+", assisted: "−" };

/** What a Set Prescription summary needs: the prescription and the Load Types its load is named for. */
type Prescribed = SetPrescription & Pick<ExerciseSlot, "loadType" | "prescribedFor">;

/** The Load Type a slot's load field is named for: the Exercise's current one, or the saved one if it no longer exists. */
const loadTypeOf = (slot: Prescribed) => slot.loadType ?? slot.prescribedFor;

/** Why a slot's Set Prescription needs checking: its Exercise's Load Type changed since it was saved. Null when it did not. */
export function loadTypeChange(slot: ExerciseSlot): string | null {
  return slot.loadType !== null && slot.loadType !== slot.prescribedFor
    ? `Load Type changed from ${slot.prescribedFor} to ${slot.loadType}: check this Set Prescription.`
    : null;
}

export const restText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * One line summing up a Set Prescription, e.g. "3 × 6–15 reps · RIR 2 · rest 2:30 · 60 kg". Without
 * `showRest` (a slot of a Superset before its last), the rest is left out: none follows the slot. A distance
 * range is in km as stored, as the Set Prescription form takes it, unless `distancesFor` names the weight unit
 * whose distance unit the user reads, as a live Session does.
 */
export function prescriptionSummary(slot: Prescribed, unit: WeightUnit, showRest = true, distancesFor?: WeightUnit): string {
  const range =
    slot.measure === "km" && distancesFor
      ? `${formatDistanceAmount(slot.min, distancesFor)}–${formatDistanceAmount(slot.max, distancesFor)} ${distanceUnitFor(distancesFor)}`
      : `${slot.min}–${slot.max} ${MEASURE_LABEL[slot.measure]}`;
  const parts = [`${slot.sets} × ${range}`];
  if (slot.rir !== null) parts.push(`RIR ${slot.rir}`);
  if (showRest) parts.push(`rest ${restText(slot.restSeconds)}`);
  if (slot.loadKg !== null) parts.push(`${LOAD_SIGN[loadTypeOf(slot)] ?? ""}${formatWeight(slot.loadKg, unit)} ${unit}`);
  return parts.join(" · ");
}

/** A blank optional field sets none; anything else is read as typed, for `setPrescriptionProblems` to judge. */
const optional = (text: string) => (text.trim() === "" ? null : typedNumber(text));

/** Far above any Set Prescription: only the steppers of a target with no upper bound stop here. */
const MAX_TARGET = 100_000;

/** What a stepper of the range adds or takes away, by what a set counts. */
const RANGE_STEP: Record<Measure, number> = { reps: 1, seconds: 5, km: 0.5 };

/**
 * What the steppers of each end of a range may write: never a value Save refuses, nor one past the other end. An other
 * end that no range can have bounds nothing. A distance is above 0, so it goes no lower than its step, or than a
 * shorter other end.
 */
function rangeBounds(measure: Measure, minText: string, maxText: string) {
  const end = (text: string) => (isRangeEnd(measure, typedNumber(text)) ? typedNumber(text) : null);
  const floor = measure === "km" ? RANGE_STEP.km : 1;
  const low = end(minText);
  const high = end(maxText);
  return {
    min: { min: Math.min(floor, high ?? floor), max: high ?? MAX_TARGET },
    max: { min: low ?? floor, max: Math.max(MAX_TARGET, low ?? 0) },
  };
}

/** One target, held as the text of its field: blank for none. `min`…`max` is what its steppers may write. */
function Field({
  label,
  value,
  min = 0,
  max = MAX_TARGET,
  step = 1,
  integer = true,
  onChange,
}: {
  label: string;
  value: string;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  onChange: (text: string) => void;
}) {
  return <NumberField label={label} value={value} onChange={onChange} min={min} max={max} step={step} integer={integer} />;
}

/** What the user has typed into a Set Prescription form, field by field. */
export type PrescriptionDraft = { sets: string; min: string; max: string; rir: string; rest: string; load: string };

/** The form's fields as a slot's saved Set Prescription fills them, loads in the user's unit. */
export function prescriptionDraft(slot: ExerciseSlot, unit: WeightUnit): PrescriptionDraft {
  return {
    sets: String(slot.sets),
    min: String(slot.min),
    max: String(slot.max),
    rir: slot.rir === null ? "" : String(slot.rir),
    rest: String(slot.restSeconds),
    load: slot.loadKg === null ? "" : formatWeight(slot.loadKg, unit),
  };
}

/**
 * Edits one Exercise Slot's Set Prescription; the fields follow the Exercise's Load Type, loads in the
 * user's unit. The draft is held by the caller, so it outlives the form being remounted when the slot
 * moves into or out of a Superset. Without `showRest` the rest field is hidden, and the saved rest is
 * validated and kept whatever the draft holds.
 */
export function SetPrescriptionForm({
  slot,
  unit,
  draft,
  onDraftChange,
  showRest = true,
  onSave,
  onCancel,
}: {
  slot: ExerciseSlot;
  unit: WeightUnit;
  draft: PrescriptionDraft;
  onDraftChange: (draft: PrescriptionDraft) => void;
  showRest?: boolean;
  onSave: (prescription: SetPrescription) => void;
  onCancel: () => void;
}) {
  const initialLoad = prescriptionDraft(slot, unit).load;
  const set = (key: keyof PrescriptionDraft) => (text: string) => onDraftChange({ ...draft, [key]: text });
  const loadLabel = LOAD_LABEL[loadTypeOf(slot)];
  const enteredLoad = optional(draft.load);
  // A distance range is typed in km, as stored.
  const prescription: SetPrescription = {
    sets: typedNumber(draft.sets),
    ...measured(slot.measure, { min: typedNumber(draft.min), max: typedNumber(draft.max) }),
    rir: optional(draft.rir),
    restSeconds: showRest ? typedNumber(draft.rest) : slot.restSeconds,
    // An untouched load keeps its exact kg, so opening and saving never drifts it by display rounding.
    loadKg: draft.load === initialLoad ? slot.loadKg : enteredLoad === null ? null : displayToKg(enteredLoad, unit),
  };
  const problems = setPrescriptionProblems(prescription);

  const range = { step: RANGE_STEP[slot.measure], integer: slot.measure !== "km" };
  const bounds = rangeBounds(slot.measure, draft.min, draft.max);

  return (
    <View className="gap-2">
      <Field label="Sets" value={draft.sets} min={1} onChange={set("sets")} />
      <Field label={`Min ${slot.measure}`} value={draft.min} onChange={set("min")} {...range} {...bounds.min} />
      <Field label={`Max ${slot.measure}`} value={draft.max} onChange={set("max")} {...range} {...bounds.max} />
      <Field label="Target RIR" value={draft.rir} max={MAX_RIR} onChange={set("rir")} />
      {showRest && <Field label="Rest (seconds)" value={draft.rest} step={15} onChange={set("rest")} />}
      {loadLabel && (
        <Field label={`${loadLabel} (${unit})`} value={draft.load} step={unit === "kg" ? 2.5 : 5} integer={false} onChange={set("load")} />
      )}
      {problems.map((problem) => (
        <Text key={problem} className="font-body text-body text-danger">
          {problem}
        </Text>
      ))}
      <View className="flex-row flex-wrap gap-2">
        <Button label="Save Set Prescription" disabled={problems.length > 0} onPress={() => onSave(prescription)} />
        <Button label="Cancel" onPress={onCancel} />
      </View>
    </View>
  );
}
