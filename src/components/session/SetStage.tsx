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
import {
  comparisonTexts,
  placeOf,
  previousCell,
  previousText,
  type ExerciseSetsRead,
  type LiveSession,
  type NextSet,
  type OpenRow,
  type RowDraft,
} from "./liveSessionModule";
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
/** The bright mark with its clock: "Set 1", or a longer name such as "Warm-up 1". */
const PILL_WIDTH = { set: 136, named: 174 };
/** What the bright mark takes where it stands alone and says of how many it is: "Set 3 of 3". */
const ALONE_WIDTH = 160;
/** What the link sign of a Superset's set adds to the pill. */
const SIGN_WIDTH = 24;
/** What a mark needs for its number, for one with a side, "2 R", and for its ✓. */
const LABEL_ROOM = { short: 18, long: 28 };
const CHECK_ROOM = 18;
/** What the set on show is called where it is not one of the Exercise's numbered sets. */
const SET_TYPE_TEXT = { working: null, "warm-up": "Warm-up", drop: "Drop set", failure: "To failure" };

/**
 * The Exercise's sets in a row, as its table numbers them: a ✓ for each one done, the one on show bright, named and with its clock,
 * and those to come dim. Where they do not all fit with their ✓ or number, the one on show stands alone and says of how many it is.
 */
export function SetSteps({
  linked = false,
  next: { rows, row: shown },
  position,
  since,
  overdue,
  buttons,
}: {
  /** Whether the set is one of a Superset, which the pill then shows with its sign. */
  linked?: boolean;
  next: NextSet;
  position: string;
  since: number | null;
  overdue: boolean;
  /** How many buttons stand beside them. */
  buttons: number;
}) {
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, 1.1);
  const sign = linked ? SIGN_WIDTH : 0;
  const pill = (SET_TYPE_TEXT[shown.setType] === null ? PILL_WIDTH.set : PILL_WIDTH.named) + sign;
  // Each mark follows a gap of 4 dp.
  const across = width - BESIDE_MARKS - buttons * BUTTON_ROOM;
  const room = rows.length > 1 ? (across - pill * scale) / (rows.length - 1) - 4 : 0;
  const needs = (row: (typeof rows)[number]) =>
    row.kind === "logged" ? CHECK_ROOM : (row.label.length > 2 ? LABEL_ROOM.long : LABEL_ROOM.short) * scale;
  const fits = rows.every((row) => row === shown || room >= needs(row));
  const named = SET_TYPE_TEXT[shown.setType] ?? `Set ${shown.label}`;
  const alone = !fits && shown.setType === "working" && across >= (ALONE_WIDTH + sign) * scale ? position.replace(/ · .*$/, "") : named;
  return (
    <View className="h-9 flex-1 flex-row items-stretch gap-1">
      {(fits ? rows : [shown]).map((row) =>
        row === shown ? (
          <View key="shown" className="flex-row items-center gap-1.5 rounded-full bg-chosen px-3.5">
            {linked && (
              <View testID="superset-sign">
                <Icon name="link-variant" size={18} color={colors["on-chosen"]} />
              </View>
            )}
            <Text
              testID="set-position"
              accessibilityLabel={position}
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              className="font-strong text-body text-on-chosen"
            >
              {/* Which warm-up it is, as the marks are numbered among all the sets. */}
              {shown.setType === "warm-up" ? position.replace(/ (of|·) .*$/, "") : alone}
            </Text>
            {since !== null && <SetClock since={since} chosen overdue={overdue} />}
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
}

/** One set to log as its screen changes it: what is typed, the steps, last time's numbers to take back and how it stands against them. */
export function setNumbers(
  live: LiveSession,
  of: ExerciseSetsRead,
  row: OpenRow,
  { unit, bodyWeightKg }: { unit: WeightUnit; bodyWeightKg: Kg | null },
) {
  const { exercise } = of;
  const { loadType, measure } = exercise;
  const type = (changes: RowDraft) => live.type(of, row, changes);
  const { previous } = row;
  const comparison =
    row.problems.length === 0
      ? compareSet({ ...row.entry, side: row.side, loadType }, previous ?? null, movedBodyWeightKg(bodyWeightKg, exercise))
      : null;
  const loadLabel = LOAD_LABEL[loadType];
  // With the room of a half kilogram also where there is none, so that a step to one changes no size.
  const wholeDigits = row.load.search(/[.,]|$/);
  return {
    type,
    previous,
    comparison,
    compared: comparison && comparisonTexts(comparison, unit),
    copy:
      previous && isSameKind(previous, exercise)
        ? () => type({ load: undefined, amount: undefined, copied: storedSetOf(previous) })
        : undefined,
    problems: row.amount.trim() === "" ? [] : row.problems,
    /** The tiles the set is typed into, the load's first where it has one. */
    tiles: [
      ...(loadLabel
        ? [
            {
              label: `${loadLabel} (${unit})`,
              unit: `${LOAD_SIGN[loadType] ?? ""}${unit}`,
              value: row.load,
              onChangeText: (load: string) => type({ load }),
              onStep: (direction: StepDirection) => {
                const at = typedNumber(row.load);
                const from = Number.isNaN(at) ? kg(0) : displayToKg(at, unit);
                type({ load: formatWeight(steppedLoad(live.loadSteps(exercise), from, direction, unit), unit) });
              },
            },
          ]
        : []),
      {
        label: amountLabel(measure, unit),
        unit: measure === "km" ? distanceUnitFor(unit) : measure,
        value: row.amount,
        onChangeText: (amount: string) => type({ amount }),
        onStep: (direction: StepDirection) => {
          const at = typedNumber(row.amount);
          type({ amount: String(steppedBy(Number.isNaN(at) ? 0 : at, AMOUNT_STEP[measure], direction)) });
        },
      },
    ],
    digits: Math.max(loadLabel ? Math.max(row.load.length, wholeDigits + 2) : 0, row.amount.length),
  };
}

/** The set's place and side, as the pill says it to a screen reader. */
export const positionOf = (of: Pick<NextSet, "exercise" | "rows" | "row">) =>
  [placeOf(of), of.row.side && (of.row.side === "left" ? "Left" : "Right")].filter(Boolean).join(" · ");

/**
 * What stands at the bottom of a set: the question whether it is done, and ✓ between ⏮ and ⏭, which logs it. Looked at during
 * the rest, ▶ stands in the place of ✓.
 */
export function SetActions({
  next,
  underWay,
  probablyDone,
  turns,
  hint,
  onDone,
  onStart,
}: {
  next: NextSet;
  underWay: boolean;
  probablyDone: boolean;
  turns: Turns;
  /** What a screen reader says of ✓ after its name. */
  hint?: string | undefined;
  onDone: (event: GestureResponderEvent) => void;
  onStart: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const name = `set ${next.row.number} ${exerciseNameOf(next.exercise)}`;
  return (
    <View>
      {/* Its room is kept, so that neither the numbers nor the button move as it appears, also while a number is typed. */}
      <Text
        testID="probably-done"
        accessibilityLiveRegion="polite"
        style={{ minHeight: PROBLEM_LINE * fontScale }}
        className="text-center font-body text-caption text-warning"
      >
        {probablyDone ? "Done with this set?" : ""}
      </Text>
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
            accessibilityHint={hint}
            disabled={next.row.problems.length > 0}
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
  );
}

/** What the set on show has beside its marks: ＋ on its last, the warm-ups' flame and ⚙. */
export function SetOptions({
  next: { exercise, row },
  warmUps,
  onAddSet,
  onOptions,
}: {
  next: NextSet;
  warmUps: { underWay: boolean; onOpen: () => void } | null;
  onAddSet: (() => void) | null;
  onOptions: () => void;
}) {
  const exerciseName = exerciseNameOf(exercise);
  return (
    <>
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
        accessibilityLabel={`Options set ${row.number} ${exerciseName}`}
        {...(row.rir !== null && { accessibilityHint: leaveRepsText(row.rir) })}
        onPress={onOptions}
      />
    </>
  );
}

/** What the whole of it takes while a number is typed, in dp, with the bars of the system. */
const ROOM_TO_TYPE = 488;
/** What a comparison takes, e.g. "+2.5 · +1", in dp at the usual text size: with each step it reads something else. */
const COMPARISON_WIDTH = 72;
/** The line that says what is wrong with a number, in dp at the usual text size. */
const PROBLEM_LINE = 18;

/**
 * The set to do, filling the screen: the Exercise by its photo and name, which set it is and how long it has been under way, its load
 * and reps in two tiles, and Done, which logs it. Looked at while the rest before it still runs, it has Start in the place of Done.
 * While a number is typed only the numbers, the question whether it is done and the button stay, above the keyboard.
 */
export function SetStage({
  live,
  next,
  unit,
  bodyWeightKg,
  underWay,
  since,
  probablyDone,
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
  /** Whether it has been under way for so long that it is probably done, and was not logged. */
  probablyDone: boolean;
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
  const exerciseName = exerciseNameOf(exercise);
  const name = `set ${row.number} ${exerciseName}`;
  const { previous, comparison, compared, copy, problems, tiles, digits } = setNumbers(live, next, row, { unit, bodyWeightKg });
  const position = positionOf(next);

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
          <>
            <View className="flex-row items-center gap-2 pt-1">
              <SetSteps
                next={next}
                position={position}
                since={underWay ? since : null}
                overdue={probablyDone}
                buttons={1 + Number(warmUps !== null) + Number(onAddSet !== null)}
              />
              <SetOptions next={next} warmUps={warmUps} onAddSet={onAddSet} onOptions={onOptions} />
            </View>
          </>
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
            <Text className="font-body text-body text-text-muted">{previousCell(previous, exercise, unit)}</Text>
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
            {tiles.map((tile) => (
              <NumberStepper key={tile.label} name={name} compact={tight} digits={digits} {...tile} />
            ))}
          </View>
        </Arrival>
        {onFinish && !typing && <Button icon="flag-checkered" label="Finish" accessibilityLabel="Finish Session" onPress={onFinish} />}
        <SetActions next={next} underWay={underWay} probablyDone={probablyDone} turns={turns} onDone={onDone} onStart={onStart} />
      </View>
    </View>
  );
}
