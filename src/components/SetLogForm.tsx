import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { SetLog, SetLogEntry } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import { SET_TYPES, setLogProblems, type SetType } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import { displayToKg, formatWeight, type WeightUnit } from "../domain/units";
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

/**
 * The entry of one set of an Exercise: load, amount, Set Type and RIR, valid before it can be submitted.
 * It keeps its values after submitting so a repeat set is one tap; its Set Type goes back to Working, so
 * a warm-up, drop or failure set is chosen for each set it applies to. With `initial` it edits a Set Log.
 */
export function SetLogForm({
  name,
  loadType,
  measure,
  unit,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  initial?: SetLog;
  submitLabel: string;
  onSubmit: (entry: SetLogEntry) => void;
  onCancel?: () => void;
}) {
  // The load field shows the saved load to one decimal; what was typed replaces it, null while it is untouched.
  const [typedLoad, setLoad] = useState<string | null>(null);
  const shownLoad = initial?.loadKg == null ? "" : formatWeight(initial.loadKg, unit);
  const load = typedLoad ?? shownLoad;
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [setType, setSetType] = useState<SetType>(initial?.setType ?? "working");
  const [rir, setRir] = useState<number | null>(initial?.rir ?? null);
  const loadLabel = LOAD_LABEL[loadType];
  // A load left as shown is the saved load itself: reading the one-decimal display back would change it.
  const unchanged = initial !== undefined && load === shownLoad;
  const loadKg = !loadLabel || load.trim() === "" ? null : unchanged ? (initial.loadKg ?? null) : displayToKg(Number(load), unit);
  const entry: SetLogEntry = { setType, amount: amount.trim() === "" ? Number.NaN : Number(amount), loadKg, rir };
  const problems = setLogProblems({ ...entry, measure }, loadType);

  return (
    <View>
      <View className="flex-row flex-wrap">
        {loadLabel && <Field label={`${loadLabel} (${unit})`} name={name} value={load} onChange={setLoad} />}
        <Field label={AMOUNT_LABEL[measure]} name={name} value={amount} onChange={setAmount} />
      </View>
      <View className="mt-2 flex-row flex-wrap">
        {SET_TYPES.map((t) => (
          <Choice key={t} label={SET_TYPE_LABEL[t]} name={name} checked={setType === t} onPress={() => setSetType(t)} />
        ))}
      </View>
      <View className="flex-row flex-wrap">
        <Choice label="No RIR" name={name} checked={rir === null} onPress={() => setRir(null)} />
        {RIRS.map((r) => (
          <Choice key={r} label={`RIR ${r}`} name={name} checked={rir === r} onPress={() => setRir(r)} />
        ))}
      </View>
      {amount.trim() !== "" &&
        problems.map((problem) => (
          <Text key={problem} className="mt-1 text-red-700">
            {problem}
          </Text>
        ))}
      <View className="flex-row">
        <Action
          label={submitLabel}
          name={name}
          disabled={problems.length > 0}
          onPress={() => {
            onSubmit(entry);
            setSetType("working");
          }}
        />
        {onCancel && <Action label="Cancel" name={name} onPress={onCancel} />}
      </View>
    </View>
  );
}
