import { Text, useWindowDimensions, View } from "react-native";
import type { SetLog, SetLogEntry } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import { SET_TYPES, SIDES, setLogProblems, type Side, type SetType } from "../domain/set-log";
import { measured, type Measure, type Measured } from "../domain/set-prescription";
import {
  displayToKm,
  distanceUnitFor,
  enteredLoadKg,
  formatDistance,
  formatWeight,
  kmToDisplay,
  typedNumber,
  type Kg,
  type WeightUnit,
} from "../domain/units";
import { LOAD_SIGN, MEASURE_LABEL, repsLeftText } from "./SetPrescriptionForm";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { Scale } from "./ui/Scale";
import { NumberDisplay } from "./ui/NumberDisplay";

/** What a set's load field is called for the Exercise's Load Type; distance Exercises have none. */
export const LOAD_LABEL: Partial<Record<LoadType, string>> = {
  external: "Load",
  bodyweight: "Added load",
  assisted: "Assistance",
  time: "Load",
};
const SIDE_LABEL: Record<Side, string> = { left: "Left", right: "Right" };
export const SET_TYPE_LABEL: Record<SetType, string> = { "warm-up": "Warm-up", working: "Working", drop: "Drop", failure: "Failure" };
/** What each Set Type is, for someone who never heard of it. That neither a drop set nor failure is needed to grow: Sødal 2023, Refalo 2023. */
const SET_TYPE_ABOUT: Record<SetType, string> = {
  "warm-up": "A light set to get ready. Not a Hard Set.",
  working: "A normal set, stopped before you have to.",
  drop: "Less weight straight after a set, without rest. Saves time, builds as much muscle as normal sets.",
  failure: "Until no rep is left. Stopping a little sooner builds about as much muscle.",
};
/** The height of a line in caption, in dp at the usual text size. */
const CAPTION_LINE = 18;
const RIRS = [0, 1, 2, 3, 4, 5];

/** A distance is typed in the user's distance unit, which goes with the weight unit. */
export const amountLabel = (measure: Measure, unit: WeightUnit) =>
  measure === "km" ? `Distance (${distanceUnitFor(unit)})` : measure === "seconds" ? "Seconds" : "Reps";

/** What a set lifts and how much of it, e.g. "62.5 kg × 8 reps". */
export function loadAndAmountText(set: { loadKg: Kg | null } & Measured<"amount">, loadType: LoadType, unit: WeightUnit): string {
  const { loadKg } = set;
  const load = loadKg === null ? "" : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(loadKg, unit)} ${unit} × `;
  return `${load}${set.measure === "km" ? formatDistance(set.amount, unit) : `${set.amount} ${MEASURE_LABEL[set.measure]}`}`;
}

/** One recorded set as the user reads it, e.g. "62.5 kg × 8 reps · left · failure · no reps left". */
export function setLogText(log: SetLog, loadType: LoadType, unit: WeightUnit): string {
  const parts = [loadAndAmountText(log, loadType, unit)];
  if (log.side !== null) parts.push(log.side);
  parts.push(log.setType);
  if (log.rir !== null) parts.push(repsLeftText(log.rir));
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

/** An amount as its field shows it: a distance is kept in km and typed in the user's unit, to three decimals. */
export function amountText(set: Measured<"amount">, unit: WeightUnit): string {
  if (set.measure !== "km") return String(set.amount);
  const distance = kmToDisplay(set.amount, unit);
  return String(Math.round(distance * 1000) / 1000 || distance);
}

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
  const typed = typedNumber(draft.amount);
  return {
    setType: draft.setType,
    // Distances are typed in the user's unit and kept in km.
    ...(measure === "km" ? { measure, amount: displayToKm(typed, unit) } : { measure, amount: typed }),
    loadKg: LOAD_LABEL[loadType] ? enteredLoadKg(draft.load, unit, filledFromKg) : null,
    rir: draft.rir,
    side: unilateral ? draft.side : null,
  };
}

/** A unilateral Exercise's side, Set Type and RIR of one set, as chosen. */
export function SetChoices({
  name,
  unilateral,
  setType,
  side,
  rir,
  onChange,
}: {
  /** Completes each choice's accessible name, e.g. "set 1 Bench Press". */
  name: string;
  unilateral: boolean;
  setType: SetType;
  side: Side | null;
  rir: number | null;
  onChange: (changes: Partial<SetDraft>) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  // What the longest explanation takes, by how much text fits a line.
  const fits = width / fontScale;
  const aboutLines = fits < 250 ? 4 : fits < 384 ? 3 : 2;
  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        {SET_TYPES.map((t) => (
          <Chip key={t} label={SET_TYPE_LABEL[t]} name={name} selected={setType === t} onPress={() => onChange({ setType: t })} />
        ))}
      </View>
      {/* The room of the longest, so that what stands below keeps its place. */}
      <Text
        testID="set-type-about"
        style={{ minHeight: aboutLines * CAPTION_LINE * fontScale }}
        className="font-body text-caption text-text-muted"
      >
        {SET_TYPE_ABOUT[setType]}
      </Text>
      {unilateral && (
        <View className="flex-row flex-wrap gap-2">
          {SIDES.map((x) => (
            <Chip key={x} label={SIDE_LABEL[x]} name={name} selected={side === x} onPress={() => onChange({ side: x })} />
          ))}
        </View>
      )}
      <View className="gap-1">
        <Text className="font-strong text-body text-text">Reps to spare</Text>
        <Scale
          stages={RIRS.map((r) => ({ value: r, text: String(r), accessibilityLabel: `RIR ${r} ${name}` }))}
          selected={rir}
          tone="chosen"
          onChoose={(r) => onChange({ rir: r === rir ? null : r })}
        />
      </View>
    </>
  );
}

/** A past set being corrected: load, amount and its choices, with why it cannot be saved yet once an amount is typed. */
function SetFields({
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
  const number = { name, size: "title" as const };
  return (
    <>
      <View className="flex-row gap-2">
        {loadLabel && (
          <NumberDisplay {...number} label={`${loadLabel} (${unit})`} value={load} onChangeText={(text) => onChange({ load: text })} />
        )}
        <NumberDisplay {...number} label={amountLabel(measure, unit)} value={amount} onChangeText={(text) => onChange({ amount: text })} />
      </View>
      <SetChoices name={name} unilateral={unilateral} setType={setType} side={side} rir={rir} onChange={onChange} />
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
  unit: WeightUnit;
  /** Whether the Exercise is unilateral, so its set needs a side. */
  unilateral: boolean;
  initial: SetLog;
  /** Only what was typed: an untouched load field shows the saved load in whatever the unit is now. */
  typed: Partial<SetDraft>;
}

/** The fields as they read now, the Set Log they stand for, and why it cannot be saved. */
export function editedSetLog({ loadType, unit, unilateral, initial, typed }: SetLogEdit) {
  const draft: SetDraft = {
    load: initial.loadKg === null ? "" : formatWeight(initial.loadKg, unit),
    amount: amountText(initial, unit),
    setType: initial.setType,
    rir: initial.rir,
    side: initial.side,
    ...typed,
  };
  const typedEntry = setLogEntryOf(draft, loadType, initial.measure, unit, initial.loadKg, unilateral);
  const entry = {
    ...typedEntry,
    // An untouched amount stays as saved: reading its shown distance back would change it.
    ...(typed.amount === undefined ? measured(initial.measure, { amount: initial.amount }) : null),
    // Without a load field (a distance) nothing here can change a saved load, so it stays.
    loadKg: LOAD_LABEL[loadType] ? typedEntry.loadKg : initial.loadKg,
  };
  const problems = setLogProblems({ ...entry, side: entry.side ?? null }, loadType, unilateral, distanceUnitFor(unit));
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
  const { name, loadType, unit, unilateral, initial } = edit;
  const { draft, problems } = editedSetLog(edit);
  return (
    <View className="gap-2">
      <SetFields
        name={name}
        loadType={loadType}
        measure={initial.measure}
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
