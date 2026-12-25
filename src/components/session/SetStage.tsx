import { Text, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { compareSet } from "../../domain/live-comparison";
import { AMOUNT_STEP, steppedBy, steppedLoad, type StepDirection } from "../../domain/load-step";
import { isSameKind, storedSetOf } from "../../domain/progression";
import { distanceUnitFor, displayToKg, formatWeight, kg, typedNumber, type Kg, type WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
import { amountLabel, LOAD_LABEL } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { leaveRepsText, LOAD_SIGN } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { NumberStepper } from "../ui/NumberStepper";
import { PressArea } from "../ui/PressArea";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { useAppData } from "../AppDataProvider";
import { DemoPhoto } from "./DemoPhoto";
import { Arrival } from "./Ground";
import { sessionStoreOf } from "./sessionStore";
import { isHardRow, placeOf, type NextSet } from "./sessionSteps";
import { comparisonTexts, previousCell, previousText, typeInto, type RowDraft } from "./setRows";
import { LiveDot, SetClock } from "./SetClock";
import { NextExercise, PreviousExercise, Transport, type Turns } from "./Transport";

/** The photo's height, of the screen's width: a little under its own, so that the numbers keep the lower half. */
const PHOTO_ASPECT = 0.85;

/**
 * Clear down to the middle, and the ground's own colour at the bottom. Two steps and no more: a third, dark at the top, brought
 * down the emulator the journeys run on, and what stands on the photo there has a ground of its own.
 */
const fadeTo = (ground: string) => `linear-gradient(to bottom, ${ground}00 45%, ${ground} 100%)`;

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

/** What the whole of it takes while a number is typed, in dp, with the bars of the system. */
const ROOM_TO_TYPE = 470;

/** The set as the button that changes what is not a number of it. */
const optionsText = ({ setType, rir, note }: NextSet["row"]) =>
  [SET_TYPE_TEXT[setType], rir === null ? null : leaveRepsText(rir), note.trim() === "" ? null : "Note"].filter(Boolean).join(" · ");

/**
 * The set to do, filling the screen: the Exercise by its photo and name, which set it is and how long it has been under way, its load
 * and reps in two tiles, and Done, which logs it. Looked at while the rest before it still runs, it has Start in the place of Done.
 * While a number is typed only the numbers and the button stay, above the keyboard.
 */
export function SetStage({
  sessionId,
  next,
  unit,
  bodyWeightKg,
  underWay,
  since,
  turns,
  onDemo,
  onOptions,
  onFinish,
  onDone,
  onStart,
}: {
  sessionId: string;
  next: NextSet;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
  /** Whether it is being done, and not only looked at during the rest. */
  underWay: boolean;
  /** The moment it was begun; null where nothing says it. */
  since: number | null;
  turns: Turns;
  onDemo: (() => void) | null;
  /** Opens the set's sheet. */
  onOptions: () => void;
  /** Ends the Session, where nothing planned is left; null while there is. */
  onFinish: (() => void) | null;
  onDone: (event: GestureResponderEvent) => void;
  /** Ends the rest. */
  onStart: () => void;
}) {
  const api = useAppData();
  const store = sessionStoreOf(api);
  const { width, height } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const typing = keyboardHeight > 0;
  // Above the keyboard of a short phone there is room for the numbers and the button, and no more.
  const tight = typing && height - keyboardHeight < ROOM_TO_TYPE;
  const { top } = useSafeAreaInsets();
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
  const loadLabel = LOAD_LABEL[loadType];
  const digits = Math.max(loadLabel ? row.load.length : 0, row.amount.length);

  return (
    <View className="flex-1">
      {!typing && (
        <View style={{ height: width * PHOTO_ASPECT }} className="min-h-0 shrink overflow-hidden">
          <Arrival from={1} style={{ flex: 1 }}>
            <DemoPhoto labelled exerciseId={exercise.exerciseId} name={exerciseName} onDemo={onDemo} />
            {/* The photo's lower half goes over into the screen, so that it has no edge. */}
            <View
              pointerEvents="none"
              style={{ backgroundImage: fadeTo(underWay ? colors.set : colors.bg) }}
              className="absolute inset-0"
            />
          </Arrival>
        </View>
      )}
      <View pointerEvents="box-none" style={typing ? { paddingTop: top + 8 } : undefined} className={`px-4 ${typing ? "" : "-mt-12"}`}>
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
            <View className="flex-row items-center justify-between gap-3">
              <View className="shrink-0 flex-row items-center gap-2 rounded-full bg-surface px-3 py-1.5">
                {underWay && <LiveDot />}
                <Text
                  testID="set-position"
                  accessibilityLiveRegion="polite"
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.1}
                  className="font-strong text-body text-text"
                >
                  {position}
                </Text>
                {underWay && since !== null && <SetClock since={since} />}
              </View>
              <PressArea
                accessibilityLabel={`Options ${name}`}
                accessibilityHint={optionsText(row)}
                onPress={onOptions}
                className="shrink flex-row items-center gap-1 pl-2"
              >
                <Text numberOfLines={1} className="shrink font-body text-caption text-text-muted">
                  {optionsText(row)}
                </Text>
                <Icon name="chevron-down" size={18} color={colors["text-muted"]} />
              </PressArea>
            </View>
            <SetSegments next={next} />
            {onFinish && (
              <View className="mt-2 items-end">
                <Button icon="flag-checkered" label="Finish" accessibilityLabel="Finish Session" onPress={onFinish} />
              </View>
            )}
          </>
        )}
      </View>
      {!typing && <View className="flex-1" />}
      <View className="gap-2 px-4 pb-3 pt-1">
        {previous && !tight && (
          <PressArea
            testID="previous-set"
            accessibilityLabel={`Previous ${name}: ${previousText(previous, unit)}${compared ? `, now ${compared.spoken}` : ""}`}
            onPress={copy}
            className="flex-row items-center justify-center gap-2"
          >
            <Icon name="history" size={18} color={colors["text-muted"]} />
            <Text className="font-body text-body text-text-muted">{`Last time ${previousCell(previous, exercise, unit)}`}</Text>
            {compared && (
              <Text
                testID="set-comparison"
                className={`font-strong text-body ${comparison.verdict === "better" ? "text-accent" : "text-text-muted"}`}
              >
                {compared.short}
              </Text>
            )}
          </PressArea>
        )}
        <Arrival>
          <View className="flex-row gap-2">
            {loadLabel && (
              <NumberStepper
                label={`${loadLabel} (${unit})`}
                name={name}
                compact={tight}
                digits={digits}
                unit={`${LOAD_SIGN[loadType] ?? ""}${unit}`}
                value={row.load}
                onChangeText={(load) => type({ load })}
                onStep={stepLoad}
              />
            )}
            <NumberStepper
              label={amountLabel(measure, unit)}
              name={name}
              compact={tight}
              digits={digits}
              unit={measure === "km" ? distanceUnitFor(unit) : measure}
              value={row.amount}
              onChangeText={(amount) => type({ amount })}
              onStep={stepAmount}
            />
          </View>
        </Arrival>
        {row.amount.trim() !== "" &&
          row.problems.map((problem) => (
            <Text key={problem} className="text-center font-body text-caption text-danger">
              {problem}
            </Text>
          ))}
        <View className="pt-1">
          <Transport left={<PreviousExercise {...turns} />} right={<NextExercise {...turns} />} {...(!typing && { turns })}>
            {underWay ? (
              <Button
                variant="primary"
                size="player"
                icon="check"
                testID="log-next-set"
                label="Done"
                accessibilityLabel={`Done, ${name}`}
                disabled={row.problems.length > 0}
                onPress={onDone}
              />
            ) : (
              <Button variant="primary" size="player" icon="play" label="Start" accessibilityLabel="Start set" onPress={onStart} />
            )}
          </Transport>
        </View>
      </View>
    </View>
  );
}
