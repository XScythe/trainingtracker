import { useEffect, useRef, type ComponentRef, type ReactNode, type Ref } from "react";
import { Text, View, type TextInput } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { bodyWeightLoadKg } from "../../domain/effective-load";
import type { LoadType } from "../../domain/exercise-enrichment";
import { isSameKind } from "../../domain/progression";
import type { Measure } from "../../domain/set-prescription";
import { distanceUnitFor, formatWeight, type WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
import { LOAD_LABEL, amountLabel, editedSetLog, setLogText, type SetDraft } from "../SetLogForm";
import { LOAD_SIGN } from "../SetPrescriptionForm";
import { CellButton } from "../ui/CellButton";
import { CheckButton } from "../ui/CheckButton";
import { Icon } from "../ui/Icon";
import { NumberDisplay } from "../ui/NumberDisplay";
import { previousCell, previousText, type LoggedRow, type OpenRow, type RowDraft } from "./setRows";

/** The column headed by what is typed into it: "kg", "+kg" for added load, "−kg" for assistance; "km", "Time", "Reps". */
const loadHeading = (loadType: LoadType, unit: WeightUnit) => `${LOAD_SIGN[loadType] ?? ""}${unit}`;
const amountHeading = (measure: Measure, unit: WeightUnit) =>
  measure === "km" ? distanceUnitFor(unit) : measure === "seconds" ? "Time" : "Reps";

/** One line of the table, cell under cell: set, previous, load, amount, ✓. A distance Exercise has no load column. */
function Cells({
  set,
  previous,
  load,
  amount,
  check,
}: {
  set: ReactNode;
  previous: ReactNode;
  load: ReactNode | null;
  amount: ReactNode;
  check: ReactNode;
}) {
  return (
    <View className="flex-row items-center gap-1">
      <View className="w-10">{set}</View>
      <View className="flex-1">{previous}</View>
      {load !== null && <View className="w-16">{load}</View>}
      <View className="w-14">{amount}</View>
      <View className="w-11">{check}</View>
    </View>
  );
}

export function SetTableHeading({ exercise, unit }: { exercise: SessionExercise; unit: WeightUnit }) {
  const heading = (text: string) => (
    <Text numberOfLines={1} adjustsFontSizeToFit className="text-center font-body text-caption uppercase text-text-muted">
      {text}
    </Text>
  );
  return (
    <Cells
      set={heading("Set")}
      previous={heading("Previous")}
      load={LOAD_LABEL[exercise.loadType] ? heading(loadHeading(exercise.loadType, unit)) : null}
      amount={heading(amountHeading(exercise.measure, unit))}
      check={
        <View className="items-center">
          <Icon name="check" size={16} color={colors["text-muted"]} />
        </View>
      }
    />
  );
}

interface NumberCellProps {
  exercise: SessionExercise;
  unit: WeightUnit;
  /** The set and the Exercise, which complete the field's accessible name. */
  name: string;
  value: string;
  muted?: boolean;
  onChangeText: (text: string) => void;
  onBlur?: () => void;
  inputRef?: Ref<ComponentRef<typeof TextInput>> | undefined;
}

/** The load field of a row, for a Load Type that has one. */
function LoadCell({ exercise, unit, ...field }: NumberCellProps) {
  return <NumberDisplay {...field} size="row" label={`${LOAD_LABEL[exercise.loadType]} (${unit})`} />;
}

/** The reps, seconds or distance field of a row. */
function AmountCell({ exercise, unit, ...field }: NumberCellProps) {
  return <NumberDisplay {...field} size="row" label={amountLabel(exercise.measure, unit)} />;
}

/** The PREVIOUS cell: tapping it copies the set into its row, when it was measured as the Exercise's sets are now. */
function PreviousCell({
  row,
  exercise,
  unit,
  name,
  onCopy,
}: {
  row: LoggedRow | OpenRow;
  exercise: SessionExercise;
  unit: WeightUnit;
  name: string;
  onCopy?: (() => void) | undefined;
}) {
  const { previous } = row;
  if (!previous) return <CellButton muted text="—" accessibilityLabel={`Previous ${name}: none`} />;
  return (
    <CellButton
      muted
      testID="previous-set"
      text={previousCell(previous, exercise, unit)}
      accessibilityLabel={`Previous ${name}: ${previousText(previous, unit)}`}
      onPress={onCopy && isSameKind(previous, exercise) ? onCopy : undefined}
    />
  );
}

/** What a set carries beyond its numbers, under its row. */
function Extras({ rir, note }: { rir: number | null; note: string | null }) {
  const parts = [rir === null ? null : `RIR ${rir}`, note?.trim()].filter(Boolean);
  if (parts.length === 0) return null;
  return <Text className="pl-11 font-body text-caption text-text-muted">{parts.join(" · ")}</Text>;
}

/**
 * What a bodyweight or assisted set effectively moves, under the load as entered; nothing for another Load Type or without a
 * Weigh-in. Shown only: a Set Log keeps what was entered.
 */
export function EffectiveLoad({
  testID,
  loadType,
  loadKg,
  bodyWeightKg,
  unit,
}: {
  testID: "effective-load" | "entry-effective-load";
  loadType: LoadType;
  loadKg: number | null;
  bodyWeightKg: number | null;
  unit: WeightUnit;
}) {
  const effectiveKg = bodyWeightLoadKg(loadType, loadKg, bodyWeightKg);
  if (effectiveKg === null) return null;
  return (
    <Text testID={testID} className="pl-11 font-body text-caption text-text-muted">
      {`Effective load: ${formatWeight(effectiveKg, unit)} ${unit}`}
    </Text>
  );
}

function Problems({ problems }: { problems: readonly string[] }) {
  return problems.map((problem) => (
    <Text key={problem} className="pl-11 font-body text-caption text-danger">
      {problem}
    </Text>
  ));
}

/** A set already logged: dimmed, its ✓ filled. Typing into it edits its Set Log; a long press opens its sheet. */
export function LoggedSetRow({
  row,
  exercise,
  unit,
  bodyWeightKg,
  typed,
  onType,
  onBlur,
  onOptions,
}: {
  row: LoggedRow;
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: number | null;
  /** What has been typed over the Set Log and not yet left. */
  typed: Partial<SetDraft>;
  onType: (changes: Partial<SetDraft>) => void;
  onBlur: () => void;
  onOptions: () => void;
}) {
  const { log } = row;
  const { loadType, measure, unilateral } = exercise;
  const name = `set ${row.number} ${exercise.exerciseName ?? exercise.exerciseId}`;
  const { draft, problems } = editedSetLog({ name, loadType, measure, unit, unilateral, initial: log, typed });
  const field = { exercise, unit, name, muted: true, onBlur };
  return (
    <View>
      <Cells
        set={<CellButton muted text={row.label} accessibilityLabel={`Options ${name}`} onPress={onOptions} onLongPress={onOptions} />}
        previous={<PreviousCell row={row} exercise={exercise} unit={unit} name={name} />}
        load={LOAD_LABEL[loadType] ? <LoadCell {...field} value={draft.load} onChangeText={(load) => onType({ load })} /> : null}
        amount={<AmountCell {...field} value={draft.amount} onChangeText={(amount) => onType({ amount })} />}
        check={
          <CheckButton
            testID="set-log"
            state="logged"
            accessibilityLabel={`Logged ${name}: ${setLogText(log, loadType, unit)}`}
            onLongPress={onOptions}
          />
        }
      />
      <Extras rir={log.rir} note={log.note} />
      <EffectiveLoad testID="effective-load" loadType={loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
      {typed.load === undefined && typed.amount === undefined ? null : <Problems problems={problems} />}
    </View>
  );
}

/** A set still to log: load and amount typed in place, ✓ logs it. */
export function OpenSetRow({
  row,
  exercise,
  unit,
  bodyWeightKg,
  current,
  next,
  focus,
  onDraft,
  onLog,
  onOptions,
}: {
  row: OpenRow;
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: number | null;
  /** Whether this is the set expected next: its ✓ is the screen's accent. */
  current: boolean;
  /** Whether this is the Exercise's own next set, which shows what it would effectively move. */
  next: boolean;
  /** Changes each time the keyboard should move to this row. */
  focus: number;
  onDraft: (changes: RowDraft) => void;
  onLog: () => void;
  onOptions: () => void;
}) {
  const name = `set ${row.number} ${exercise.exerciseName ?? exercise.exerciseId}`;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (focus > 0) input.current?.focus();
  }, [focus]);
  const field = { exercise, unit, name };
  const hasLoad = LOAD_LABEL[exercise.loadType] !== undefined;
  const { previous } = row;
  return (
    <View testID={current ? "current-set" : undefined}>
      <Cells
        set={<CellButton text={row.label} accessibilityLabel={`Options ${name}`} onPress={onOptions} onLongPress={onOptions} />}
        previous={
          <PreviousCell
            row={row}
            exercise={exercise}
            unit={unit}
            name={name}
            onCopy={
              previous &&
              (() => onDraft({ load: undefined, amount: undefined, copied: { loadKg: previous.loadKg, amount: previous.amount } }))
            }
          />
        }
        load={hasLoad ? <LoadCell {...field} inputRef={input} value={row.load} onChangeText={(load) => onDraft({ load })} /> : null}
        amount={
          <AmountCell {...field} inputRef={hasLoad ? undefined : input} value={row.amount} onChangeText={(amount) => onDraft({ amount })} />
        }
        check={
          <CheckButton
            state={current ? "next" : "open"}
            accessibilityLabel={`Log ${name}`}
            disabled={row.problems.length > 0}
            onPress={onLog}
          />
        }
      />
      <Extras rir={row.rir} note={row.note} />
      {next && (
        <EffectiveLoad
          testID="entry-effective-load"
          loadType={exercise.loadType}
          loadKg={row.entry.loadKg}
          bodyWeightKg={bodyWeightKg}
          unit={unit}
        />
      )}
      {row.amount.trim() !== "" && <Problems problems={row.problems} />}
    </View>
  );
}
