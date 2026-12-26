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
import { RoundButton } from "../ui/RoundButton";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { useAppData } from "../AppDataProvider";
import { DemoPhoto } from "./DemoPhoto";
import { Arrival } from "./Ground";
import { sessionStoreOf } from "./sessionStore";
import { placeOf, type NextSet } from "./sessionSteps";
import { comparisonTexts, previousCell, previousText, typeInto, type RowDraft } from "./setRows";
import { SetClock } from "./SetClock";
import { NextExercise, PreviousExercise, Transport, type Turns } from "./Transport";

/** The photo's height at most, of the screen's width. It gives way to what stands below it, and more would show too little of its sides. */
const PHOTO_ASPECT = 1.1;

/**
 * Clear down to the middle, and the ground's own colour at the bottom. Two steps and no more: a third, dark at the top, brought
 * down the emulator the journeys run on, and what stands on the photo there has a ground of its own.
 */
const fadeTo = (ground: string) => `linear-gradient(to bottom, ${ground}00 45%, ${ground} 100%)`;

/** From this many on, a set's mark has no room for its number. */
const MANY_SETS = 8;
/** What the set on show is called where it is not one of the Exercise's numbered sets. */
const SET_TYPE_TEXT = { working: null, "warm-up": "Warm-up", drop: "Drop set", failure: "To failure" };

/**
 * The Exercise's sets in a row, as its table numbers them: a ✓ for each one done, the one on show bright, named and with its clock,
 * and those to come dim.
 */
function SetSteps({ next: { rows, row: shown }, position, since }: { next: NextSet; position: string; since: number | null }) {
  return (
    <View className="h-9 flex-1 flex-row items-stretch gap-1">
      {rows.map((row) =>
        row === shown ? (
          <View key="shown" className="flex-row items-center gap-1.5 rounded-full bg-chosen px-3.5">
            <Text
              testID="set-position"
              accessibilityLabel={position}
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              className="font-strong text-body text-on-chosen"
            >
              {SET_TYPE_TEXT[shown.setType] ?? `Set ${shown.label}`}
            </Text>
            {since !== null && <SetClock since={since} chosen />}
          </View>
        ) : (
          <View
            key={row.number}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            className={`max-w-12 flex-1 items-center justify-center rounded-full ${row.kind === "logged" ? "bg-tonal" : "bg-surface"}`}
          >
            {row.kind === "logged" ? (
              <Icon name="check" size={18} color={colors["on-tonal"]} />
            ) : (
              rows.length < MANY_SETS && (
                <Text numberOfLines={1} maxFontSizeMultiplier={1.1} className="font-strong text-body text-text-muted">
                  {row.label}
                </Text>
              )
            )}
          </View>
        ),
      )}
    </View>
  );
}

/** What the whole of it takes while a number is typed, in dp, with the bars of the system. */
const ROOM_TO_TYPE = 470;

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
      {/* Room to spare goes where the photo has faded out, so that the name, the sets and the numbers stay together above the button. */}
      {!typing && <View className="flex-1" />}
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
            <View className="flex-row items-center gap-2 pt-1">
              <SetSteps next={next} position={position} since={underWay ? since : null} />
              <RoundButton
                look={row.rir !== null || row.note.trim() !== "" ? "chosen" : "plain"}
                icon="tune-variant"
                accessibilityLabel={`Options ${name}`}
                {...(row.rir !== null && { accessibilityHint: leaveRepsText(row.rir) })}
                onPress={onOptions}
              />
            </View>
          </>
        )}
      </View>
      <View className="gap-2 px-4 pb-3 pt-3">
        {previous && !tight && (
          <PressArea
            testID="previous-set"
            accessibilityLabel={`Previous ${name}: ${previousText(previous, unit)}${compared ? `, now ${compared.spoken}` : ""}`}
            onPress={copy}
            className="flex-row items-center justify-center gap-2"
          >
            <Icon name="history" size={18} color={colors["text-muted"]} />
            <Text className="font-body text-body text-text-muted">{previousCell(previous, exercise, unit)}</Text>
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
        {onFinish && !typing && <Button icon="flag-checkered" label="Finish" accessibilityLabel="Finish Session" onPress={onFinish} />}
        <View className="pt-1">
          <Transport left={<PreviousExercise {...turns} />} right={<NextExercise {...turns} />}>
            {underWay ? (
              <Button
                variant="primary"
                size="player"
                bare
                icon="check"
                testID="log-next-set"
                label="Done"
                accessibilityLabel={`Done, ${name}`}
                disabled={row.problems.length > 0}
                onPress={onDone}
              />
            ) : (
              <Button variant="primary" size="player" bare icon="play" label="Start" accessibilityLabel="Start set" onPress={onStart} />
            )}
          </Transport>
        </View>
      </View>
    </View>
  );
}
