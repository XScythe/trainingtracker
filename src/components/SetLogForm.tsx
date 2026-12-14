import { Text, View } from "react-native";
import type { SetLog, SetLogEntry } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import { SET_TYPES, SIDES, setLogProblems, type Side, type SetType } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import {
  displayToKm,
  distanceUnitFor,
  enteredLoadKg,
  formatDistance,
  formatWeight,
  km,
  kmToDisplay,
  type Kg,
  type WeightUnit,
} from "../domain/units";
import { LOAD_SIGN, MEASURE_LABEL } from "./SetPrescriptionForm";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { NumberDisplay } from "./ui/NumberDisplay";

/** What a set's load field is called for the Exercise's Load Type; distance Exercises have none. */
const LOAD_LABEL: Partial<Record<LoadType, string>> = { external: "Load", bodyweight: "Added load", assisted: "Assistance", time: "Load" };
const SIDE_LABEL: Record<Side, string> = { left: "Left", right: "Right" };
const SET_TYPE_LABEL: Record<SetType, string> = { "warm-up": "Warm-up", working: "Working", drop: "Drop", failure: "Failure" };
const RIRS = [0, 1, 2, 3, 4, 5];

/** A distance is typed in the user's distance unit, which goes with the weight unit. */
const amountLabel = (measure: Measure, unit: WeightUnit) =>
  measure === "km" ? `Distance (${distanceUnitFor(unit)})` : measure === "seconds" ? "Seconds" : "Reps";

/** What a set lifts and how much of it, e.g. "62.5 kg × 8 reps". */
export function loadAndAmountText(
  { loadKg, amount }: { loadKg: Kg | null; amount: number },
  measure: Measure,
  loadType: LoadType,
  unit: WeightUnit,
): string {
  const load = loadKg === null ? "" : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(loadKg, unit)} ${unit} × `;
  return `${load}${measure === "km" ? formatDistance(km(amount), unit) : `${amount} ${MEASURE_LABEL[measure]}`}`;
}

/** One recorded set as the user reads it, e.g. "62.5 kg × 8 reps · left · failure · RIR 0". */
export function setLogText(log: SetLog, loadType: LoadType, unit: WeightUnit): string {
  const parts = [loadAndAmountText(log, log.measure, loadType, unit)];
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
  suggestion === null ? "" : String(measure === "km" ? kmToDisplay(km(suggestion.amount), unit) : suggestion.amount);

/**
 * The Set Log a draft stands for. `filledFromKg` is the stored load its load field was filled with, kept while left as shown.
 * A Load Type without a load field gets none, and only a unilateral Exercise's set has a side.
 */
export function setLogEntryOf(
  draft: SetDraft,
  loadType: LoadType,
  measure: Measure,
  unit: WeightUnit,
  filledFromKg: Kg | null,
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
  size = "display",
}: {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  unilateral: boolean;
  draft: SetDraft;
  problems: readonly string[];
  onChange: (changes: Partial<SetDraft>) => void;
  /** `display` mid-Session, `title` when correcting a past set. */
  size?: "display" | "title";
}) {
  const loadLabel = LOAD_LABEL[loadType];
  const { load, amount, setType, rir, side } = draft;
  const number = { name, size };
  return (
    <>
      <View className="flex-row gap-2">
        {loadLabel && (
          <NumberDisplay {...number} label={`${loadLabel} (${unit})`} value={load} onChangeText={(text) => onChange({ load: text })} />
        )}
        <NumberDisplay {...number} label={amountLabel(measure, unit)} value={amount} onChangeText={(text) => onChange({ amount: text })} />
      </View>
      <View className="flex-row flex-wrap gap-2">
        {SET_TYPES.map((t) => (
          <Chip key={t} label={SET_TYPE_LABEL[t]} name={name} selected={setType === t} onPress={() => onChange({ setType: t })} />
        ))}
      </View>
      {unilateral && (
        <View className="flex-row flex-wrap gap-2">
          {SIDES.map((x) => (
            <Chip key={x} label={SIDE_LABEL[x]} name={name} selected={side === x} onPress={() => onChange({ side: x })} />
          ))}
        </View>
      )}
      <View className="flex-row flex-wrap gap-2">
        <Chip label="No RIR" name={name} selected={rir === null} onPress={() => onChange({ rir: null })} />
        {RIRS.map((r) => (
          <Chip key={r} label={`RIR ${r}`} name={name} selected={rir === r} onPress={() => onChange({ rir: r })} />
        ))}
      </View>
      {amount.trim() !== "" &&
        problems.map((problem) => (
          <Text key={problem} className="font-body text-caption text-danger">
            {problem}
          </Text>
        ))}
    </>
  );
}

/** A recorded Set Log being edited: what it holds, and what has been typed over that so far. */
export interface SetLogEdit {
  name: string;
  loadType: LoadType;
  measure: Measure;
  unit: WeightUnit;
  /** Whether the Exercise is unilateral, so its set needs a side. */
  unilateral: boolean;
  initial: SetLog;
  /** Only what was typed: an untouched load field shows the saved load in whatever the unit is now. */
  typed: Partial<SetDraft>;
}

/** The fields as they read now, the Set Log they stand for, and why it cannot be saved. */
function editedSetLog({ loadType, measure, unit, unilateral, initial, typed }: SetLogEdit) {
  const draft: SetDraft = {
    load: initial.loadKg === null ? "" : formatWeight(initial.loadKg, unit),
    amount: String(measure === "km" ? kmToDisplay(km(initial.amount), unit) : initial.amount),
    setType: initial.setType,
    rir: initial.rir,
    side: initial.side,
    ...typed,
  };
  // Without a load field (a distance) nothing here can change a saved load, so it stays.
  const typedEntry = setLogEntryOf(draft, loadType, measure, unit, initial.loadKg, unilateral);
  const entry = LOAD_LABEL[loadType] ? typedEntry : { ...typedEntry, loadKg: initial.loadKg };
  const problems = setLogProblems({ ...entry, side: entry.side ?? null, measure }, loadType, unilateral, distanceUnitFor(unit));
  return { draft, entry, problems };
}

/** Editing a recorded Set Log: its fields filled with what was saved. `SaveSetLogButton` saves them, from the screen's footer. */
export function SetLogForm({
  onType,
  onCancel,
  ...edit
}: SetLogEdit & {
  onType: (changes: Partial<SetDraft>) => void;
  onCancel?: () => void;
}) {
  const { name, loadType, measure, unit, unilateral } = edit;
  const { draft, problems } = editedSetLog(edit);
  return (
    <View className="gap-2">
      <SetFields
        size="title"
        name={name}
        loadType={loadType}
        measure={measure}
        unit={unit}
        unilateral={unilateral}
        draft={draft}
        problems={problems}
        onChange={onType}
      />
      {onCancel && <Button label="Cancel" name={name} onPress={onCancel} />}
    </View>
  );
}

/** Saves an edited Set Log, once it is valid. */
export function SaveSetLogButton({ onSave, ...edit }: SetLogEdit & { onSave: (entry: SetLogEntry) => void }) {
  const { entry, problems } = editedSetLog(edit);
  return (
    <Button variant="primary" size="large" label="Save" name={edit.name} disabled={problems.length > 0} onPress={() => onSave(entry)} />
  );
}
