import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { SetLog, SetLogEntry } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import { SET_TYPES, setLogProblems, type SetType } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import { enteredLoadKg, formatWeight, type WeightUnit } from "../domain/units";
import { Action } from "./Action";
import { Choice } from "./Choice";
import { LOAD_SIGN, MEASURE_LABEL } from "./SetPrescriptionForm";

/** What a set's load field is called for the Exercise's Load Type; distance Exercises have none. */
const LOAD_LABEL: Partial<Record<LoadType, string>> = { external: "Load", bodyweight: "Added load", assisted: "Assistance", time: "Load" };
const AMOUNT_LABEL: Record<Measure, string> = { reps: "Reps", seconds: "Seconds", km: "km" };
const SET_TYPE_LABEL: Record<SetType, string> = { "warm-up": "Warm-up", working: "Working", drop: "Drop", failure: "Failure" };
const RIRS = [0, 1, 2, 3, 4, 5];

/** One recorded set as the user reads it, e.g. "62.5 kg × 8 reps · failure · RIR 0". */
export function setLogText(log: SetLog, loadType: LoadType, unit: WeightUnit): string {
  const load = log.loadKg === null ? "" : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(log.loadKg, unit)} ${unit} × `;
  const parts = [`${load}${log.amount} ${MEASURE_LABEL[log.measure]}`, log.setType];
  if (log.rir !== null) parts.push(`RIR ${log.rir}`);
  return parts.join(" · ");
}

/** The fields of one set, as typed. */
export interface SetDraft {
  load: string;
  amount: string;
  setType: SetType;
  rir: number | null;
}

export const EMPTY_DRAFT: SetDraft = { load: "", amount: "", setType: "working", rir: null };

/**
 * The Set Log a draft stands for. `filledFromKg` is the stored load its load field was filled with, kept while left as shown.
 * A Load Type without a load field gets none.
 */
export function setLogEntryOf(draft: SetDraft, loadType: LoadType, unit: WeightUnit, filledFromKg: number | null): SetLogEntry {
  return {
    setType: draft.setType,
    amount: draft.amount.trim() === "" ? Number.NaN : Number(draft.amount),
    loadKg: LOAD_LABEL[loadType] ? enteredLoadKg(draft.load, unit, filledFromKg) : null,
    rir: draft.rir,
  };
}

/** A number field; its accessible name adds the Exercise, e.g. "Reps Bench Press", since every Exercise has one. */
function Field({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (text: string) => void }) {
  return (
    <View className="mr-4 mt-2 w-28">
      <Text className="text-sm text-gray-600">{label}</Text>
      <TextInput
        accessibilityLabel={`${label} ${name}`}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        className="border-b border-gray-300 py-1 text-base"
      />
    </View>
  );
}

/** The entry of one set: load, amount, Set Type and RIR, with why it cannot be saved yet once an amount is typed. */
export function SetFields({
  name,
  loadType,
  measure,
  unit,
  draft,
  problems,
  onChange,
}: {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  draft: SetDraft;
  problems: readonly string[];
  onChange: (changes: Partial<SetDraft>) => void;
}) {
  const loadLabel = LOAD_LABEL[loadType];
  const { load, amount, setType, rir } = draft;
  return (
    <>
      <View className="flex-row flex-wrap">
        {loadLabel && <Field label={`${loadLabel} (${unit})`} name={name} value={load} onChange={(text) => onChange({ load: text })} />}
        <Field label={AMOUNT_LABEL[measure]} name={name} value={amount} onChange={(text) => onChange({ amount: text })} />
      </View>
      <View className="mt-2 flex-row flex-wrap">
        {SET_TYPES.map((t) => (
          <Choice key={t} label={SET_TYPE_LABEL[t]} name={name} checked={setType === t} onPress={() => onChange({ setType: t })} />
        ))}
      </View>
      <View className="flex-row flex-wrap">
        <Choice label="No RIR" name={name} checked={rir === null} onPress={() => onChange({ rir: null })} />
        {RIRS.map((r) => (
          <Choice key={r} label={`RIR ${r}`} name={name} checked={rir === r} onPress={() => onChange({ rir: r })} />
        ))}
      </View>
      {amount.trim() !== "" &&
        problems.map((problem) => (
          <Text key={problem} className="mt-1 text-red-700">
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
  initial,
  onSave,
  onCancel,
}: {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  initial: SetLog;
  onSave: (entry: SetLogEntry) => void;
  onCancel?: () => void;
}) {
  // Only what was typed is held: an untouched load field shows the saved load in whatever the unit is now.
  const [typed, setTyped] = useState<Partial<SetDraft>>({});
  const draft: SetDraft = {
    load: initial.loadKg === null ? "" : formatWeight(initial.loadKg, unit),
    amount: String(initial.amount),
    setType: initial.setType,
    rir: initial.rir,
    ...typed,
  };
  // Without a load field (a distance) nothing here can change a saved load, so it stays.
  const typedEntry = setLogEntryOf(draft, loadType, unit, initial.loadKg);
  const entry = LOAD_LABEL[loadType] ? typedEntry : { ...typedEntry, loadKg: initial.loadKg };
  const problems = setLogProblems({ ...entry, measure }, loadType);

  return (
    <View>
      <SetFields
        name={name}
        loadType={loadType}
        measure={measure}
        unit={unit}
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
