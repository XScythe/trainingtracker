import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { SetLog, SetLogEntry } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import { SET_TYPES, SIDES, setLogProblems, type Side, type SetType } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import { displayToKm, distanceUnitFor, enteredLoadKg, formatDistance, formatWeight, kmToDisplay, type WeightUnit } from "../domain/units";
import { Action } from "./Action";
import { Choice } from "./Choice";
import { LOAD_SIGN, MEASURE_LABEL } from "./SetPrescriptionForm";

/** What a set's load field is called for the Exercise's Load Type; distance Exercises have none. */
const LOAD_LABEL: Partial<Record<LoadType, string>> = { external: "Load", bodyweight: "Added load", assisted: "Assistance", time: "Load" };
const SIDE_LABEL: Record<Side, string> = { left: "Left", right: "Right" };
const SET_TYPE_LABEL: Record<SetType, string> = { "warm-up": "Warm-up", working: "Working", drop: "Drop", failure: "Failure" };
const RIRS = [0, 1, 2, 3, 4, 5];

/** A distance is typed in the user's distance unit, which goes with the weight unit. */
const amountLabel = (measure: Measure, unit: WeightUnit) =>
  measure === "km" ? `Distance (${distanceUnitFor(unit)})` : measure === "seconds" ? "Seconds" : "Reps";

/** One recorded set as the user reads it, e.g. "62.5 kg × 8 reps · left · failure · RIR 0". */
export function setLogText(log: SetLog, loadType: LoadType, unit: WeightUnit): string {
  const load = log.loadKg === null ? "" : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(log.loadKg, unit)} ${unit} × `;
  const amount = log.measure === "km" ? formatDistance(log.amount, unit) : `${log.amount} ${MEASURE_LABEL[log.measure]}`;
  const parts = [`${load}${amount}`];
  if (log.side !== null) parts.push(log.side);
  parts.push(log.setType);
  if (log.rir !== null) parts.push(`RIR ${log.rir}`);
  return parts.join(" · ");
}

/** The fields of one set, as typed. */
export interface SetDraft {
  load: string;
  amount: string;
  setType: SetType;
  rir: number | null;
  side: Side | null;
}

export const EMPTY_DRAFT: SetDraft = { load: "", amount: "", setType: "working", rir: null, side: null };

/** The Progression Suggestion's amount as the amount field shows it; a distance is kept in km and typed in the user's unit. */
export const suggestedAmountText = (suggestion: { amount: number } | null, measure: Measure, unit: WeightUnit) =>
  suggestion === null ? "" : String(measure === "km" ? kmToDisplay(suggestion.amount, unit) : suggestion.amount);

/**
 * The Set Log a draft stands for. `filledFromKg` is the stored load its load field was filled with, kept while left as shown.
 * A Load Type without a load field gets none, and only a unilateral Exercise's set has a side.
 */
export function setLogEntryOf(
  draft: SetDraft,
  loadType: LoadType,
  measure: Measure,
  unit: WeightUnit,
  filledFromKg: number | null,
  unilateral: boolean,
): SetLogEntry {
  const typed = draft.amount.trim() === "" ? Number.NaN : Number(draft.amount);
  return {
    setType: draft.setType,
    // Distances are typed in the user's unit and kept in km.
    amount: measure === "km" ? displayToKm(typed, unit) : typed,
    loadKg: LOAD_LABEL[loadType] ? enteredLoadKg(draft.load, unit, filledFromKg) : null,
    rir: draft.rir,
    side: unilateral ? draft.side : null,
  };
}

/** A number field; its accessible name adds the Exercise, e.g. "Reps Bench Press", since every Exercise has one. */
function Field({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (text: string) => void }) {
  return (
    <View className="mr-4 mt-2 w-28">
      <Text className="text-sm text-text-muted">{label}</Text>
      <TextInput
        accessibilityLabel={`${label} ${name}`}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        className="border-b border-border py-1 text-base text-text"
      />
    </View>
  );
}

/** The entry of one set: load, amount, Set Type, side for a unilateral Exercise, and RIR, with why it cannot be saved yet once an amount is typed. */
export function SetFields({
  name,
  loadType,
  measure,
  unit,
  unilateral,
  draft,
  problems,
  onChange,
}: {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  unilateral: boolean;
  draft: SetDraft;
  problems: readonly string[];
  onChange: (changes: Partial<SetDraft>) => void;
}) {
  const loadLabel = LOAD_LABEL[loadType];
  const { load, amount, setType, rir, side } = draft;
  return (
    <>
      <View className="flex-row flex-wrap">
        {loadLabel && <Field label={`${loadLabel} (${unit})`} name={name} value={load} onChange={(text) => onChange({ load: text })} />}
        <Field label={amountLabel(measure, unit)} name={name} value={amount} onChange={(text) => onChange({ amount: text })} />
      </View>
      <View className="mt-2 flex-row flex-wrap">
        {SET_TYPES.map((t) => (
          <Choice key={t} label={SET_TYPE_LABEL[t]} name={name} checked={setType === t} onPress={() => onChange({ setType: t })} />
        ))}
      </View>
      {unilateral && (
        <View className="flex-row flex-wrap">
          {SIDES.map((x) => (
            <Choice key={x} label={SIDE_LABEL[x]} name={name} checked={side === x} onPress={() => onChange({ side: x })} />
          ))}
        </View>
      )}
      <View className="flex-row flex-wrap">
        <Choice label="No RIR" name={name} checked={rir === null} onPress={() => onChange({ rir: null })} />
        {RIRS.map((r) => (
          <Choice key={r} label={`RIR ${r}`} name={name} checked={rir === r} onPress={() => onChange({ rir: r })} />
        ))}
      </View>
      {amount.trim() !== "" &&
        problems.map((problem) => (
          <Text key={problem} className="mt-1 text-danger">
            {problem}
          </Text>
        ))}
    </>
  );
}

/** Editing a recorded Set Log: its fields filled with what was saved, valid before it can be saved. */
export function SetLogForm({
  name,
  loadType,
  measure,
  unit,
  unilateral,
  initial,
  onSave,
  onCancel,
}: {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  /** Whether the Exercise is unilateral, so its set needs a side. */
  unilateral: boolean;
  initial: SetLog;
  onSave: (entry: SetLogEntry) => void;
  onCancel?: () => void;
}) {
  // Only what was typed is held: an untouched load field shows the saved load in whatever the unit is now.
  const [typed, setTyped] = useState<Partial<SetDraft>>({});
  const draft: SetDraft = {
    load: initial.loadKg === null ? "" : formatWeight(initial.loadKg, unit),
    amount: String(measure === "km" ? kmToDisplay(initial.amount, unit) : initial.amount),
    setType: initial.setType,
    rir: initial.rir,
    side: initial.side,
    ...typed,
  };
  // Without a load field (a distance) nothing here can change a saved load, so it stays.
  const typedEntry = setLogEntryOf(draft, loadType, measure, unit, initial.loadKg, unilateral);
  const entry = LOAD_LABEL[loadType] ? typedEntry : { ...typedEntry, loadKg: initial.loadKg };
  const problems = setLogProblems({ ...entry, side: entry.side ?? null, measure }, loadType, unilateral, distanceUnitFor(unit));

  return (
    <View>
      <SetFields
        name={name}
        loadType={loadType}
        measure={measure}
        unit={unit}
        unilateral={unilateral}
        draft={draft}
        problems={problems}
        onChange={(changes) => setTyped((before) => ({ ...before, ...changes }))}
      />
      <View className="flex-row">
        <Action label="Save" name={name} disabled={problems.length > 0} onPress={() => onSave(entry)} />
        {onCancel && <Action label="Cancel" name={name} onPress={onCancel} />}
      </View>
    </View>
  );
}
