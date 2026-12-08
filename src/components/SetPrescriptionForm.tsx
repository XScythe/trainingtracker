import { Text, TextInput, View } from "react-native";
import type { ExerciseSlot, SetPrescriptionInput } from "../data/api";
import type { LoadType } from "../domain/exercise-enrichment";
import { setPrescriptionProblems, type Measure, type SetPrescription } from "../domain/set-prescription";
import { displayToKg, distanceUnitFor, formatDistanceAmount, formatWeight, type WeightUnit } from "../domain/units";
import { Action } from "./Action";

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

const required = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const optional = (text: string) => (text.trim() === "" ? null : Number(text));

function Field({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <View className="mr-4 mt-2 w-28">
      <Text className="text-sm text-gray-600">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        className="border-b border-gray-300 py-1 text-base"
      />
    </View>
  );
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
  onSave: (prescription: SetPrescriptionInput) => void;
  onCancel: () => void;
}) {
  const initialLoad = prescriptionDraft(slot, unit).load;
  const set = (key: keyof PrescriptionDraft) => (text: string) => onDraftChange({ ...draft, [key]: text });
  const loadLabel = LOAD_LABEL[loadTypeOf(slot)];
  const enteredLoad = optional(draft.load);
  const prescription: SetPrescriptionInput = {
    sets: required(draft.sets),
    min: required(draft.min),
    max: required(draft.max),
    rir: optional(draft.rir),
    restSeconds: showRest ? required(draft.rest) : slot.restSeconds,
    // An untouched load keeps its exact kg, so opening and saving never drifts it by display rounding.
    loadKg: draft.load === initialLoad ? slot.loadKg : enteredLoad === null ? null : displayToKg(enteredLoad, unit),
  };
  const problems = setPrescriptionProblems({ ...prescription, measure: slot.measure });

  return (
    <View>
      <View className="flex-row flex-wrap">
        <Field label="Sets" value={draft.sets} onChange={set("sets")} />
        <Field label={`Min ${slot.measure}`} value={draft.min} onChange={set("min")} />
        <Field label={`Max ${slot.measure}`} value={draft.max} onChange={set("max")} />
        <Field label="Target RIR" value={draft.rir} onChange={set("rir")} />
        {showRest && <Field label="Rest (seconds)" value={draft.rest} onChange={set("rest")} />}
        {loadLabel && <Field label={`${loadLabel} (${unit})`} value={draft.load} onChange={set("load")} />}
      </View>
      {problems.map((problem) => (
        <Text key={problem} className="mt-1 text-red-700">
          {problem}
        </Text>
      ))}
      <View className="mt-2 flex-row">
        <Action label="Save Set Prescription" disabled={problems.length > 0} onPress={() => onSave(prescription)} />
        <Action label="Cancel" onPress={onCancel} />
      </View>
    </View>
  );
}
