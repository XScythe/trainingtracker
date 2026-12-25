import { useEffect, useEffectEvent, useRef, type ComponentRef, type ReactNode, type Ref } from "react";
import { Text, View, type TextInput } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { bodyWeightLoadKg } from "../../domain/effective-load";
import type { LoadType } from "../../domain/exercise-enrichment";
import { compareSet } from "../../domain/live-comparison";
import type { NewPersonalRecord } from "../../domain/personal-records";
import { isSameKind, storedSetOf } from "../../domain/progression";
import type { Measure } from "../../domain/set-prescription";
import { distanceUnitFor, formatWeight, type Kg, type WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
import { recordText } from "../recordFormat";
import { LOAD_LABEL, amountLabel, editedSetLog, setLogText, type SetDraft } from "../SetLogForm";
import { leaveRepsText, LOAD_SIGN, repsLeftText } from "../SetPrescriptionForm";
import { CellButton } from "../ui/CellButton";
import { CheckButton } from "../ui/CheckButton";
import { Icon } from "../ui/Icon";
import { NumberDisplay } from "../ui/NumberDisplay";
import { comparisonTexts, previousCell, previousText, type LoggedRow, type OpenRow, type RowDraft } from "./setRows";

/** The column headed by what is typed into it: "kg", "+kg" for added load, "−kg" for assistance; "km", "Time", "Reps". */
const loadHeading = (loadType: LoadType, unit: WeightUnit) => `${LOAD_SIGN[loadType] ?? ""}${unit}`;
const amountHeading = (measure: Measure, unit: WeightUnit) =>
  measure === "km" ? distanceUnitFor(unit) : measure === "seconds" ? "Time" : "Reps";

/**
 * One line of the table, cell under cell: set, previous, load, amount, ✓. A distance Exercise has no load column. Each
 * column is as wide as its control's press area at least, down to 320 dp inside a Superset: the set column 48, previous
 * what is left (48 or more), load 64, reps 56, ✓ 56. What shows is drawn inside that.
 */
function Cells({
  set,
  previous,
  load,
  amount,
  check,
  testID,
}: {
  set: ReactNode;
  previous: ReactNode;
  load: ReactNode | null;
  amount: ReactNode;
  check: ReactNode;
  testID?: string;
}) {
  return (
    <View testID={testID} className="flex-row items-center">
      <View className="w-12">{set}</View>
      <View className="flex-1">{previous}</View>
      {load !== null && <View className="w-16">{load}</View>}
      <View className="w-14">{amount}</View>
      <View className="w-14 items-center">{check}</View>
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
  softKeyboard?: boolean | undefined;
}

/** The load field of a row, for a Load Type that has one. */
function LoadCell({ exercise, unit, ...field }: NumberCellProps) {
  return <NumberDisplay {...field} size="row" label={`${LOAD_LABEL[exercise.loadType]} (${unit})`} />;
}

/** The reps, seconds or distance field of a row. */
function AmountCell({ exercise, unit, ...field }: NumberCellProps) {
  return <NumberDisplay {...field} size="row" label={amountLabel(exercise.measure, unit)} />;
}

/**
 * The PREVIOUS cell: tapping it copies the set into its row, when it was measured as the Exercise's sets are now. Under a set
 * already logged it says what that set did more or less.
 */
function PreviousCell({
  row,
  exercise,
  unit,
  name,
  bodyWeightKg = null,
  onCopy,
}: {
  row: LoggedRow | OpenRow;
  exercise: SessionExercise;
  unit: WeightUnit;
  name: string;
  bodyWeightKg?: Kg | null;
  onCopy?: (() => void) | undefined;
}) {
  const { previous } = row;
  if (!previous) return <CellButton muted text="–" accessibilityLabel={`Previous ${name}: none`} />;
  const comparison = row.kind === "logged" ? compareSet({ ...row.log, loadType: exercise.loadType }, previous, bodyWeightKg) : null;
  const compared = comparison && comparisonTexts(comparison, unit);
  return (
    <CellButton
      muted
      testID="previous-set"
      text={previousCell(previous, exercise, unit)}
      detail={compared?.short}
      progress={comparison?.verdict === "better"}
      accessibilityLabel={`Previous ${name}: ${previousText(previous, unit)}${compared ? `, now ${compared.spoken}` : ""}`}
      onPress={onCopy && isSameKind(previous, exercise) ? onCopy : undefined}
    />
  );
}

/** What a set carries beyond its numbers, right under them. */
function Extras({ reps, note }: { reps: string | null; note: string | null }) {
  const parts = [reps, note?.trim()].filter(Boolean);
  if (parts.length === 0) return null;
  return <Text className="-mt-1 pb-2 pl-12 pr-14 text-right font-body text-caption text-text-muted">{parts.join(" · ")}</Text>;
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
  loadKg: Kg | null;
  bodyWeightKg: Kg | null;
  unit: WeightUnit;
}) {
  const effectiveKg = bodyWeightLoadKg(loadType, loadKg, bodyWeightKg);
  if (effectiveKg === null) return null;
  return (
    <Text testID={testID} className="pl-12 font-body text-caption text-text-muted">
      {`Effective load: ${formatWeight(effectiveKg, unit)} ${unit}`}
    </Text>
  );
}

function Problems({ problems }: { problems: readonly string[] }) {
  return problems.map((problem) => (
    <Text key={problem} className="pl-12 font-body text-caption text-danger">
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
  records,
  typed,
  onType,
  onBlur,
  onOptions,
}: {
  row: LoggedRow;
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
  /** The Personal Records the set set, most telling first. */
  records: readonly NewPersonalRecord[];
  /** What has been typed over the Set Log and not yet left. */
  typed: Partial<SetDraft>;
  onType: (changes: Partial<SetDraft>) => void;
  onBlur: () => void;
  onOptions: () => void;
}) {
  const { log } = row;
  const { loadType, unilateral } = exercise;
  const name = `set ${row.number} ${exercise.exerciseName ?? exercise.exerciseId}`;
  const { draft, problems } = editedSetLog({ name, loadType, unit, unilateral, initial: log, typed });
  const field = { exercise, unit, name, muted: true, onBlur };
  return (
    // The line keeps what stands under a set's numbers with it, apart from the next set.
    <View className="border-b border-surface-raised">
      <Cells
        testID="set-row"
        set={<CellButton muted text={row.label} accessibilityLabel={`Options ${name}`} onPress={onOptions} onLongPress={onOptions} />}
        previous={<PreviousCell row={row} exercise={exercise} unit={unit} name={name} bodyWeightKg={bodyWeightKg} />}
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
      {records[0] && (
        <Text testID="set-personal-record" accessibilityLiveRegion="polite" className="pl-12 font-body text-caption text-accent">
          {`Personal Record. ${recordText(records[0], loadType, unit)}`}
        </Text>
      )}
      <Extras reps={log.rir === null ? null : repsLeftText(log.rir)} note={log.note} />
      <EffectiveLoad testID="effective-load" loadType={loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
      {typed.load === undefined && typed.amount === undefined ? null : <Problems problems={problems} />}
    </View>
  );
}

/** A field that can be given the focus. */
export type FocusField = Pick<ComponentRef<typeof TextInput>, "focus">;

/** A set still to log: load and amount typed in place, ✓ logs it. */
export function OpenSetRow({
  row,
  exercise,
  unit,
  bodyWeightKg,
  current,
  next,
  focus,
  onFocused,
  onField,
  onDraft,
  onLog,
  onOptions,
}: {
  row: OpenRow;
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
  /** Whether this is the set expected next: its ✓ is the screen's accent. */
  current: boolean;
  /** Whether this is the Exercise's own next set, which shows what it would effectively move. */
  next: boolean;
  /** Set while this row is asked to take the focus: with the keyboard it was up for, else without opening it. */
  focus: { keyboard: boolean } | null;
  /** The focus has been taken: the request is over. */
  onFocused: () => void;
  /** The field that takes this row's focus, once it is drawn; null when the row goes. */
  onField: (field: FocusField | null) => void;
  onDraft: (changes: RowDraft) => void;
  onLog: () => void;
  onOptions: () => void;
}) {
  const name = `set ${row.number} ${exercise.exerciseName ?? exercise.exerciseId}`;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const hasLoad = LOAD_LABEL[exercise.loadType] !== undefined;
  const amountOrLoad = hasLoad ? "load" : "amount";
  const typed = useRef(false);
  const takeFocus = useEffectEvent(() => {
    input.current?.focus();
    // A field given the focus before the set above it was logged gets its suggested number afterwards, not selected: a digit
    // typed would be added to it. What has been typed there by now stays as it is.
    if (!typed.current) input.current?.setSelection(0, row[amountOrLoad].length);
    onFocused();
  });
  // Android answers a new field's call for the keyboard only once a frame has drawn it.
  const offerField = useEffectEvent((field: FocusField | null) => onField(field));
  useEffect(() => {
    const frame = requestAnimationFrame(() => offerField(input.current));
    return () => {
      cancelAnimationFrame(frame);
      offerField(null);
    };
  }, []);
  useEffect(() => {
    if (!focus) return;
    typed.current = false;
    // Android runs a focus command before the frame that draws a new field, and before the prop updates of its own frame, so the
    // field would still show the keyboard for one issued now. The second frame comes after the one that told it not to.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => takeFocus());
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  // Read by the field as it takes the focus, then true again, so that a tap on it brings the keyboard up.
  const softKeyboard = focus?.keyboard !== false;
  const type = (changes: RowDraft) => {
    typed.current = true;
    onDraft(changes);
  };
  const field = { exercise, unit, name };
  const { previous } = row;
  return (
    <View testID={current ? "current-set" : undefined} className={current ? "rounded-control bg-tonal" : "border-b border-surface-raised"}>
      <Cells
        testID="set-row"
        set={<CellButton text={row.label} accessibilityLabel={`Options ${name}`} onPress={onOptions} onLongPress={onOptions} />}
        previous={
          <PreviousCell
            row={row}
            exercise={exercise}
            unit={unit}
            name={name}
            onCopy={previous && (() => onDraft({ load: undefined, amount: undefined, copied: storedSetOf(previous) }))}
          />
        }
        load={
          hasLoad ? (
            <LoadCell {...field} inputRef={input} softKeyboard={softKeyboard} value={row.load} onChangeText={(load) => type({ load })} />
          ) : null
        }
        amount={
          <AmountCell
            {...field}
            inputRef={hasLoad ? undefined : input}
            softKeyboard={hasLoad ? undefined : softKeyboard}
            value={row.amount}
            onChangeText={(amount) => type({ amount })}
          />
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
      {/* The sets after it are to end the same way, so it is said once. */}
      <Extras reps={row.rir === null || !next ? null : leaveRepsText(row.rir)} note={row.note} />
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
