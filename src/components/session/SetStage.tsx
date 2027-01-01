import type { ReactNode } from "react";
import { Text, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { movedBodyWeightKg } from "../../domain/body-weight-share";
import { compareSet } from "../../domain/live-comparison";
import { AMOUNT_STEP, steppedBy, steppedLoad, type StepDirection } from "../../domain/load-step";
import { isSameKind, storedSetOf } from "../../domain/progression";
import { distanceUnitFor, displayToKg, formatWeight, kg, typedNumber, type Kg, type WeightUnit } from "../../domain/units";
import { colors, TOUCH_TARGET } from "../../theme";
import { amountLabel, LOAD_LABEL } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { leaveRepsText, LOAD_SIGN } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { NumberStepper } from "../ui/NumberStepper";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { DemoPhoto } from "./DemoPhoto";
import { Arrival } from "./Ground";
import { comparisonTexts, placeOf, previousCell, previousText, type LiveSession, type NextSet, type RowDraft } from "./liveSessionModule";
import { SetClock } from "./SetClock";
import { NextExercise, PreviousExercise, Transport, type Turns } from "./Transport";

/** The photo's height at most, of the screen's width. It gives way to what stands below it, and more would show too little of its sides. */
const PHOTO_ASPECT = 1.1;

/**
 * Clear down to the middle, and the ground's own colour at the bottom. Two steps and no more: a third, dark at the top, brought
 * down the emulator the journeys run on, and what stands on the photo there has a ground of its own.
 */
const fadeTo = (ground: string) => `linear-gradient(to bottom, ${ground}00 45%, ${ground} 100%)`;

/** What stands beside the marks of the sets, a button and its gap for each beside them, and what the pill of the set on show takes, in dp at the usual text size. */
const BESIDE_MARKS = 36;
const BUTTON_ROOM = TOUCH_TARGET + 8;
/**
 * The bright mark with its clock: "Set 1", or a longer name such as "Warm-up 1"; on an Exercise done a side at a time it names
 * the side too, "Set 1 · Right".
 */
const PILL_WIDTH = { set: 136, named: 174 };
const SIDED_PILL_WIDTH = { set: 188, named: 232 };
/** What the bright mark takes where it stands alone and says of how many it is: "Set 3 of 3", "Set 3 of 3 · Right". */
const ALONE_WIDTH = 160;
const SIDED_ALONE_WIDTH = 232;
/** The most buttons that stand beside the marks. */
const MOST_BUTTONS = 3;
/** What a mark needs for its number, for one with a side, "2 R", and for its ✓. */
const LABEL_ROOM = { short: 18, long: 28 };
const CHECK_ROOM = 18;
/** What the set on show is called where it is not one of the Exercise's numbered sets. */
const SET_TYPE_TEXT = { working: null, "warm-up": "Warm-up", drop: "Drop set", failure: "To failure" };
const SIDE_TEXT = { left: "Left", right: "Right" };

/**
 * The Exercise's sets in a row, as its table numbers them: a ✓ for each one done, the one on show bright, named and with its clock,
 * and those to come dim. Where they do not all fit with their ✓ or number, the one on show stands alone and says of how many it is.
 * `children` are the buttons beside them, which go under them where the name with its side would be cut off beside them.
 */
function SetSteps({
  next: { rows, row: shown },
  position,
  since,
  buttons,
  children,
}: {
  next: NextSet;
  position: string;
  since: number | null;
  /** How many buttons stand beside them. */
  buttons: number;
  children: ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, 1.1);
  const side = shown.side && SIDE_TEXT[shown.side];
  const pill = (side ? SIDED_PILL_WIDTH : PILL_WIDTH)[SET_TYPE_TEXT[shown.setType] === null ? "set" : "named"];
  // By the most buttons there can be, so that the row does not move as one comes and goes.
  const below = side !== null && width - BESIDE_MARKS - MOST_BUTTONS * BUTTON_ROOM < pill * scale;
  // Each mark follows a gap of 4 dp.
  const across = width - BESIDE_MARKS - (below ? 0 : buttons * BUTTON_ROOM);
  const room = rows.length > 1 ? (across - pill * scale) / (rows.length - 1) - 4 : 0;
  const needs = (row: (typeof rows)[number]) =>
    row.kind === "logged" ? CHECK_ROOM : (row.label.length > 2 ? LABEL_ROOM.long : LABEL_ROOM.short) * scale;
  const fits = rows.every((row) => row === shown || room >= needs(row));
  // Without the side's letter, which the pill says as a word.
  const named = [SET_TYPE_TEXT[shown.setType] ?? `Set ${shown.label.split(" ")[0]}`, side].filter(Boolean).join(" · ");
  const aloneWidth = side ? SIDED_ALONE_WIDTH : ALONE_WIDTH;
  const alone = !fits && shown.setType === "working" && across >= aloneWidth * scale ? position : named;
  const marks = (
    <View testID="set-marks" className={`h-9 flex-row items-stretch gap-1 ${below ? "" : "flex-1"}`}>
      {(fits ? rows : [shown]).map((row) =>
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
              {/* Which warm-up it is, as the marks are numbered among all the sets. */}
              {shown.setType === "warm-up" ? position.replace(/ of \d+/, "") : alone}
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
              <Text numberOfLines={1} maxFontSizeMultiplier={1.1} className="font-strong text-body text-text-muted">
                {row.label}
              </Text>
            )}
          </View>
        ),
      )}
    </View>
  );
  return (
    <View className={`gap-2 pt-1 ${below ? "" : "flex-row items-center"}`}>
      {marks}
      <View className="flex-row justify-end gap-2">{children}</View>
    </View>
  );
}

/** What the whole of it takes while a number is typed, in dp, with the bars of the system. */
const ROOM_TO_TYPE = 470;
/** What a comparison takes, e.g. "+2.5 · +1", in dp at the usual text size: with each step it reads something else. */
const COMPARISON_WIDTH = 72;
/** The line that says what is wrong with a number, in dp at the usual text size. */
const PROBLEM_LINE = 18;

/**
 * The set to do, filling the screen: the Exercise by its photo and name, which set it is and how long it has been under way, its load
 * and reps in two tiles, and Done, which logs it. Looked at while the rest before it still runs, it has Start in the place of Done.
 * While a number is typed only the numbers and the button stay, above the keyboard.
 */
export function SetStage({
  live,
  next,
  unit,
  bodyWeightKg,
  underWay,
  since,
  turns,
  onDemo,
  onOptions,
  warmUps,
  onAddSet,
  onFinish,
  onDone,
  onStart,
}: {
  live: LiveSession;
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
  /** The way to the Exercise's warm-ups, and whether the user is being led through them; null where it can have none. */
  warmUps: { underWay: boolean; onOpen: () => void } | null;
  /** Gives the Exercise one set more after the one on show, its last; null where others follow. */
  onAddSet: (() => void) | null;
  /** Ends the Session, where nothing planned is left; null while there is. */
  onFinish: (() => void) | null;
  onDone: (event: GestureResponderEvent) => void;
  /** Ends the rest. */
  onStart: () => void;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const typing = keyboardHeight > 0;
  // Above the keyboard of a short phone there is room for the numbers and the button, and no more.
  const tight = typing && height - keyboardHeight < ROOM_TO_TYPE;
  const { top } = useSafeAreaInsets();
  const { exercise, row } = next;
  const { loadType, measure } = exercise;
  const exerciseName = exerciseNameOf(exercise);
  const name = `set ${row.number} ${exerciseName}`;
  const type = (changes: RowDraft) => live.type(next, row, changes);

  const { previous } = row;
  const comparison =
    row.problems.length === 0
      ? compareSet({ ...row.entry, side: row.side, loadType }, previous ?? null, movedBodyWeightKg(bodyWeightKg, exercise))
      : null;
  const compared = comparison && comparisonTexts(comparison, unit);
  const copy =
    previous && isSameKind(previous, exercise)
      ? () => type({ load: undefined, amount: undefined, copied: storedSetOf(previous) })
      : undefined;

  const stepLoad = (direction: StepDirection) => {
    const at = typedNumber(row.load);
    type({
      load: formatWeight(steppedLoad(live.loadSteps(exercise), Number.isNaN(at) ? kg(0) : displayToKg(at, unit), direction, unit), unit),
    });
  };
  const stepAmount = (direction: StepDirection) => {
    const at = typedNumber(row.amount);
    type({ amount: String(steppedBy(Number.isNaN(at) ? 0 : at, AMOUNT_STEP[measure], direction)) });
  };
  const position = [placeOf(next), row.side && SIDE_TEXT[row.side]].filter(Boolean).join(" · ");
  const loadLabel = LOAD_LABEL[loadType];
  // With the room of a half kilogram also where there is none, so that a step to one changes no size.
  const wholeDigits = row.load.search(/[.,]|$/);
  const digits = Math.max(loadLabel ? Math.max(row.load.length, wholeDigits + 2) : 0, row.amount.length);
  const problems = row.amount.trim() === "" ? [] : row.problems;

  return (
    <View className="flex-1">
      {!typing && (
        <View style={{ height: width * PHOTO_ASPECT }} className="min-h-0 shrink overflow-hidden">
          <Arrival from={1} style={{ flex: 1 }}>
            <DemoPhoto
              large
              exerciseId={exercise.exerciseId}
              name={exerciseName}
              onDemo={onDemo}
              shade={
                // The photo's lower half goes over into the screen, so that it has no edge.
                <View
                  pointerEvents="none"
                  style={{ backgroundImage: fadeTo(underWay ? colors.set : colors.bg) }}
                  className="absolute inset-0"
                />
              }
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
          <SetSteps
            next={next}
            position={position}
            since={underWay ? since : null}
            buttons={1 + Number(warmUps !== null) + Number(onAddSet !== null)}
          >
            {onAddSet && <RoundButton look="plain" icon="plus" accessibilityLabel={`Add set ${exerciseName}`} onPress={onAddSet} />}
            {warmUps && (
              <RoundButton
                look={warmUps.underWay ? "chosen" : "plain"}
                icon="fire"
                accessibilityLabel={`Warm-ups ${exerciseName}`}
                onPress={warmUps.onOpen}
              />
            )}
            <RoundButton
              look={row.rir !== null || row.note.trim() !== "" ? "chosen" : "plain"}
              icon="tune-variant"
              accessibilityLabel={`Options ${name}`}
              {...(row.rir !== null && { accessibilityHint: leaveRepsText(row.rir) })}
              onPress={onOptions}
            />
          </SetSteps>
        )}
      </View>
      <View className="gap-2 px-4 pb-3 pt-3">
        {/* In the place of last time's set, so that neither the numbers nor the button move while one is typed. */}
        {problems.length > 0 || !previous || tight ? (
          <View style={{ minHeight: previous && !tight ? TOUCH_TARGET : PROBLEM_LINE * fontScale }} className="justify-center">
            {problems.map((problem) => (
              <Text key={problem} className="text-center font-body text-caption text-danger">
                {problem}
              </Text>
            ))}
          </View>
        ) : (
          <PressArea
            testID="previous-set"
            accessibilityLabel={`Previous ${name}: ${previousText(previous, unit)}${compared ? `, now ${compared.spoken}` : ""}`}
            onPress={copy}
            className="flex-row items-center justify-center gap-2"
          >
            <Icon name="history" size={18} color={colors["text-muted"]} />
            <Text className="font-body text-body text-text-muted">{previousCell(previous, exercise, unit, row.side)}</Text>
            <Text
              testID={compared ? "set-comparison" : undefined}
              style={{ minWidth: COMPARISON_WIDTH * fontScale }}
              className={`font-strong text-body ${comparison?.verdict === "better" ? "text-accent" : "text-text-muted"}`}
            >
              {compared?.short}
            </Text>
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
              <Button
                variant="primary"
                size="player"
                icon="play"
                label={placeOf(next).replace(/ of .*$/, "")}
                accessibilityLabel="Start set"
                onPress={onStart}
              />
            )}
          </Transport>
        </View>
      </View>
    </View>
  );
}
