import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { compareSet } from "../../domain/live-comparison";
import { AMOUNT_STEP, steppedBy, steppedLoad, type StepDirection } from "../../domain/load-step";
import { isSameKind, storedSetOf } from "../../domain/progression";
import { distanceUnitFor, displayToKg, formatWeight, kg, typedNumber, type Kg, type WeightUnit } from "../../domain/units";
import { colors, TOUCH_TARGET } from "../../theme";
import { ExercisePhoto } from "../ExercisePhoto";
import { amountLabel, LOAD_LABEL } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { LOAD_SIGN } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";
import { NumberStepper } from "../ui/NumberStepper";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { useAppData } from "../AppDataProvider";
import { SetSheet } from "./SetSheet";
import { sessionStoreOf } from "./sessionStore";
import { isHardRow, placeOf, type NextSet } from "./sessionSteps";
import { comparisonTexts, previousCell, previousText, typeInto, type RowDraft } from "./setRows";

/** The photo's height, of the screen's width: a little under its own, so that the numbers keep the lower half. */
const PHOTO_ASPECT = 0.85;

/** Dark at the top, for what stands on it there, clear in the middle, and the screen's own colour at the bottom. */
const FADE = `linear-gradient(to bottom, ${colors.bg}99 0%, ${colors.bg}00 35%, ${colors.bg}00 45%, ${colors.bg} 100%)`;

/** What one of the Exercise's sets is: done, the one on show, or still to come. */
function SetSegments({ next }: { next: NextSet }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-row gap-1.5">
      {next.rows.filter(isHardRow).map((row, i) => (
        <View
          key={i}
          className={`h-1.5 flex-1 rounded-full ${row.kind === "logged" ? "bg-accent" : row === next.row ? "bg-text" : "bg-surface-raised"}`}
        />
      ))}
    </View>
  );
}

const SET_TYPE_TEXT = { working: "Working set", "warm-up": "Warm-up", drop: "Drop set", failure: "To failure" };

/** The set as the button that changes what is not a number of it. */
const optionsText = ({ setType, rir, note }: NextSet["row"]) =>
  [SET_TYPE_TEXT[setType], rir === null ? null : `RIR ${rir}`, note.trim() === "" ? null : "Note"].filter(Boolean).join(" · ");

/**
 * The set to do, filling the screen: the Exercise by its photo and name, which set it is and what it was last time, then its load
 * and reps between steppers, and the button that logs it. While a number is typed only the numbers and the button stay, above the
 * keyboard.
 */
export function SetStage({
  sessionId,
  next,
  unit,
  bodyWeightKg,
  onLog,
}: {
  sessionId: string;
  next: NextSet;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
  onLog: (event: GestureResponderEvent) => void;
}) {
  const api = useAppData();
  const store = sessionStoreOf(api);
  const { width } = useWindowDimensions();
  const typing = useKeyboardHeight() > 0;
  const { top } = useSafeAreaInsets();
  const [choosing, setChoosing] = useState(false);
  const { exercise, rows, table, row } = next;
  const { loadType, measure } = exercise;
  const exerciseName = exerciseNameOf(exercise);
  const name = `set ${row.number} ${exerciseName}`;
  const type = (changes: RowDraft) => store.setDraft(sessionId, exercise.id, typeInto(table, row.key, changes));

  const { previous } = row;
  const comparison =
    row.problems.length === 0 ? compareSet({ ...row.entry, side: row.side, loadType }, previous ?? null, bodyWeightKg) : null;
  const compared = comparison && comparisonTexts(comparison, unit);
  const copy =
    previous && isSameKind(previous, exercise)
      ? () => type({ load: undefined, amount: undefined, copied: storedSetOf(previous) })
      : undefined;

  const stepLoad = (direction: StepDirection) => {
    const at = typedNumber(row.load);
    const from = { profile: store.profile(), exercise: store.past(exercise).details };
    type({ load: formatWeight(steppedLoad(from, Number.isNaN(at) ? kg(0) : displayToKg(at, unit), direction, unit), unit) });
  };
  const stepAmount = (direction: StepDirection) => {
    const at = typedNumber(row.amount);
    type({ amount: String(steppedBy(Number.isNaN(at) ? 0 : at, AMOUNT_STEP[measure], direction)) });
  };
  const position = [placeOf(rows, row), row.side && (row.side === "left" ? "Left" : "Right")].filter(Boolean).join(" · ");

  return (
    <View className="flex-1">
      {!typing && (
        <View style={{ height: width * PHOTO_ASPECT }} className="min-h-0 shrink overflow-hidden">
          <ExercisePhoto exerciseId={exercise.exerciseId} iconSize={72} />
          {/* The photo's lower half goes over into the screen, so that it has no edge. */}
          <View style={{ backgroundImage: FADE }} className="absolute inset-0" />
        </View>
      )}
      <View style={typing ? { paddingTop: top + 8 } : undefined} className={`gap-3 px-4 ${typing ? "" : "-mt-12"}`}>
        <Text
          testID="session-exercise-name"
          accessibilityRole="header"
          numberOfLines={typing ? 1 : 2}
          className="font-display text-title text-text"
        >
          {exerciseName}
        </Text>
        {!typing && (
          <>
            <SetSegments next={next} />
            <View className="flex-row items-center justify-between gap-3">
              <Text testID="set-position" className="shrink font-strong text-body text-text">
                {position}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Options ${name}`}
                accessibilityHint={optionsText(row)}
                onPress={() => setChoosing(true)}
                style={{ minHeight: TOUCH_TARGET }}
                className="justify-center rounded-control bg-surface-raised px-4 active:opacity-80"
              >
                <Text numberOfLines={1} className="font-strong text-body text-text">
                  {optionsText(row)}
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
      {!typing && <View className="flex-1" />}
      <View className="gap-2 px-4 pb-4 pt-2">
        {previous && (
          <Pressable
            testID="previous-set"
            accessibilityRole={copy ? "button" : "text"}
            accessibilityLabel={`Previous ${name}: ${previousText(previous, unit)}${compared ? `, now ${compared.spoken}` : ""}`}
            disabled={!copy}
            onPress={copy}
            style={{ minHeight: TOUCH_TARGET }}
            className="flex-row items-center justify-center gap-2 active:opacity-80"
          >
            <Text className="font-body text-body text-text-muted">{`Last time ${previousCell(previous, exercise, unit)}`}</Text>
            {compared && (
              <Text
                testID="set-comparison"
                className={`font-strong text-body ${comparison.verdict === "better" ? "text-accent" : "text-text-muted"}`}
              >
                {compared.short}
              </Text>
            )}
          </Pressable>
        )}
        {LOAD_LABEL[loadType] && (
          <NumberStepper
            label={`${LOAD_LABEL[loadType]} (${unit})`}
            name={name}
            unit={`${LOAD_SIGN[loadType] ?? ""}${unit}`}
            value={row.load}
            onChangeText={(load) => type({ load })}
            onStep={stepLoad}
          />
        )}
        <NumberStepper
          label={amountLabel(measure, unit)}
          name={name}
          unit={measure === "km" ? distanceUnitFor(unit) : measure}
          value={row.amount}
          onChangeText={(amount) => type({ amount })}
          onStep={stepAmount}
        />
        {row.amount.trim() !== "" &&
          row.problems.map((problem) => (
            <Text key={problem} className="text-center font-body text-caption text-danger">
              {problem}
            </Text>
          ))}
        <Button
          variant="primary"
          size="large"
          testID="log-next-set"
          label="Log set"
          accessibilityLabel={`Log ${name}`}
          disabled={row.problems.length > 0}
          onPress={onLog}
        />
      </View>
      {choosing && (
        <SetSheet
          exercise={exercise}
          number={row.number}
          setType={row.setType}
          side={row.side}
          rir={row.rir}
          note={row.note}
          onChange={type}
          remove={null}
          onClose={() => setChoosing(false)}
        />
      )}
    </View>
  );
}
