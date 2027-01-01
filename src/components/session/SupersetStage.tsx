import { ScrollView, Text, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionExercise } from "../../data/sessions";
import type { Kg, WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
import { ExerciseThumb } from "../ExercisePhoto";
import { exerciseNameOf } from "../sessionFormat";
import { loadAndAmountText } from "../SetLogForm";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { NumberStepper } from "../ui/NumberStepper";
import { PressArea } from "../ui/PressArea";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { DemoPhoto } from "./DemoPhoto";
import { Arrival } from "./Ground";
import { previousCell, previousText, type LiveSession, type NextSet, type SupersetMemberRead } from "./liveSessionModule";
import { positionOf, SetActions, setNumbers, SetOptions, SetSteps } from "./SetStage";
import type { Turns } from "./Transport";

/** What the buttons in the screen's corners take at its top, in dp. */
const CORNERS = 60;
/** What the corners, the marks of the sets, the question and ✓ take beside the halves, in dp at the usual text size. */
const AROUND_HALVES = 215;
/** What one of three or more takes that is a line, with the gap above it, in dp. */
const LINE = 56;
/** The least a half is high, in dp, for − and + to stand under their numbers with the photo above. */
const ROOMY_HALF = 270;
/** What the whole of it takes while a number is typed, in dp, with the bars of the system. */
const ROOM_TO_TYPE = 488;
/** More than these do not fit on a screen together, and scroll. */
const MOST_IN_SIGHT = 4;

interface Shared {
  live: LiveSession;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
}

const RoundDone = () => (
  <View testID="round-done" className="h-6 w-6 items-center justify-center rounded-full bg-tonal">
    <Icon name="check" size={16} color={colors["on-tonal"]} />
  </View>
);

/** What a screen reader hears of one of the Superset: its name, whether its set of the round is done, and which set it does next. */
function spokenOf({ of, row, done }: SupersetMemberRead, lit: boolean): string {
  const name = exerciseNameOf(of.exercise);
  if (!row) return `${name}, done`;
  return [name, done && !lit && "set done", positionOf({ ...of, row })].filter(Boolean).join(", ");
}

/** One that is not being done where there are three or more: a line with its photo, name and numbers, lit by a press. */
function Line({ member, unit, onLight }: { member: SupersetMemberRead; unit: WeightUnit; onLight: () => void }) {
  const { of, row, last, done } = member;
  const { exercise } = of;
  const set = row ? (row.problems.length === 0 ? row.entry : null) : (last?.log ?? null);
  const numbers = set && loadAndAmountText(set, exercise.loadType, unit);
  return (
    <PressArea
      testID="superset-line"
      accessibilityLabel={[spokenOf(member, false), numbers].filter(Boolean).join(", ")}
      onPress={row ? onLight : undefined}
      className="flex-row items-center gap-2 px-1.5"
    >
      <View className="opacity-40">
        <ExerciseThumb exerciseId={exercise.exerciseId} size="small" />
      </View>
      {done && <RoundDone />}
      <Text numberOfLines={1} className="flex-1 font-strong text-body text-text-muted">
        {exerciseNameOf(exercise)}
      </Text>
      <Text numberOfLines={1} className="font-body text-body text-text-muted">
        {numbers}
      </Text>
    </PressArea>
  );
}

/**
 * One Exercise of the Superset as half the screen: its photo and name, last time's set, and its numbers. The one being done has an
 * accent edge, and the other is dimmed. A press on it lights it, as does typing into it; − and + change its numbers where it stands.
 */
function Half({
  live,
  unit,
  bodyWeightKg,
  member,
  lit,
  roomy,
  typing,
  compact,
  onLight,
  onDemo,
}: Shared & {
  member: SupersetMemberRead;
  lit: boolean;
  /** Whether there is the height for the photo above the name, and for − and + under the numbers. */
  roomy: boolean;
  typing: boolean;
  compact: boolean;
  onLight: () => void;
  onDemo: (() => void) | null;
}) {
  const { fontScale } = useWindowDimensions();
  const { of, row, last, done } = member;
  const { exercise } = of;
  const exerciseName = exerciseNameOf(exercise);
  const numbers = row && setNumbers(live, of, row, { unit, bodyWeightKg });
  const name = row && `set ${row.number} ${exerciseName}`;
  const photo = <DemoPhoto exerciseId={exercise.exerciseId} name={exerciseName} onDemo={onDemo} />;
  const dimmed = lit ? "" : "opacity-40";
  return (
    <PressArea
      wraps
      testID="superset-half"
      accessibilityLabel={exerciseName}
      onPress={row ? onLight : undefined}
      className={`gap-1 rounded-card border-2 ${lit ? "border-accent" : "border-transparent"} ${typing ? "" : "flex-1"}`}
    >
      {roomy && !typing && (
        <View className="min-h-12 flex-1 overflow-hidden rounded-control">
          <View className={`absolute inset-0 ${dimmed}`}>{photo}</View>
        </View>
      )}
      <View className={`flex-row items-center gap-2 px-1 ${roomy || typing ? "" : "flex-1"}`}>
        {!roomy && <View className={`min-h-12 w-14 self-stretch overflow-hidden rounded-control ${dimmed}`}>{photo}</View>}
        <PressArea
          accessibilityLabel={spokenOf(member, lit)}
          selected={lit}
          onPress={row ? onLight : undefined}
          className="flex-1 flex-row items-center gap-1.5"
        >
          {done && !lit && <RoundDone />}
          <Text
            numberOfLines={typing ? 1 : 2}
            className={`flex-1 ${roomy ? "font-display text-heading" : "font-strong text-body"} ${lit ? "text-text" : "text-text-muted"}`}
          >
            {exerciseName}
          </Text>
        </PressArea>
        {numbers &&
          (numbers.problems.length > 0 ? (
            <View className="max-w-32">
              {numbers.problems.map((problem) => (
                <Text key={problem} className="text-right font-body text-caption text-danger">
                  {problem}
                </Text>
              ))}
            </View>
          ) : (
            numbers.previous && (
              <PressArea
                testID={lit ? "previous-set" : undefined}
                accessibilityLabel={`Previous ${name}: ${previousText(numbers.previous, unit)}${numbers.compared ? `, now ${numbers.compared.spoken}` : ""}`}
                onPress={numbers.copy}
                className="items-end justify-center"
              >
                <View className="flex-row items-center gap-1">
                  <Icon name="history" size={16} color={colors["text-muted"]} />
                  <Text className="font-body text-caption text-text-muted">{previousCell(numbers.previous, exercise, unit)}</Text>
                </View>
                {/* Its line is kept, so that the name keeps its width as the numbers change. */}
                <Text
                  testID={lit && numbers.compared ? "set-comparison" : undefined}
                  style={{ minWidth: 72 * fontScale }}
                  className={`text-right font-strong text-caption ${numbers.comparison?.verdict === "better" ? "text-accent" : "text-text-muted"}`}
                >
                  {numbers.compared?.short}
                </Text>
              </PressArea>
            )
          ))}
      </View>
      {numbers ? (
        <View className="flex-row gap-1">
          {numbers.tiles.map((tile) => (
            <NumberStepper
              key={tile.label}
              name={name!}
              beside={!roomy}
              tiles={numbers.tiles.length}
              compact={compact}
              dim={!lit}
              digits={numbers.digits}
              onFocus={onLight}
              {...tile}
            />
          ))}
        </View>
      ) : (
        <View className="min-h-12 items-center justify-center">
          {last && <Text className="font-body text-body text-text-muted">{loadAndAmountText(last.log, exercise.loadType, unit)}</Text>}
        </View>
      )}
    </PressArea>
  );
}

/**
 * The set to do of a Superset, filling the screen: the set screen with each of its Exercises as a half over one ✓, which logs the
 * lit one. Of three or more, those not being done are lines. While a number is typed only its half and ✓ stay, above the keyboard.
 */
export function SupersetStage({
  live,
  next,
  superset,
  unit,
  bodyWeightKg,
  underWay,
  since,
  probablyDone,
  turns,
  onDemoOf,
  onOptions,
  warmUps,
  onAddSet,
  onFinish,
  onDone,
  onStart,
}: Shared & {
  next: NextSet;
  superset: NonNullable<ReturnType<LiveSession["superset"]>>;
  /** Whether it is being done, and not only looked at during the rest. */
  underWay: boolean;
  /** The moment it was begun; null where nothing says it. */
  since: number | null;
  probablyDone: boolean;
  turns: Turns;
  onDemoOf: (exercise: SessionExercise) => (() => void) | null;
  onOptions: () => void;
  warmUps: { underWay: boolean; onOpen: () => void } | null;
  onAddSet: (() => void) | null;
  onFinish: (() => void) | null;
  onDone: (event: GestureResponderEvent) => void;
  onStart: () => void;
}) {
  const { height, fontScale } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const typing = keyboardHeight > 0;
  const { members, follows } = superset;
  const lines = members.length > 2;
  // By the screen alone, so that the keyboard changes nothing about the field being typed in.
  const space = height - top - bottom - AROUND_HALVES * Math.max(1, fontScale) - (lines ? (members.length - 1) * LINE : 0);
  const roomy = space / (lines ? 1 : 2) >= ROOMY_HALF * Math.max(1, fontScale);

  const halves = (
    <View style={typing ? { paddingTop: top + 8 } : undefined} className={`flex-1 gap-2 px-1 pt-2 ${typing ? "justify-end" : ""}`}>
      {members.map((member) => {
        const { exercise } = member.of;
        const lit = exercise.id === next.exercise.id;
        if (typing && !lit) return null;
        const light = () => live.turnTo(exercise.id);
        return lines && !lit ? (
          <Line key={exercise.id} member={member} unit={unit} onLight={light} />
        ) : (
          <Half
            key={exercise.id}
            live={live}
            unit={unit}
            bodyWeightKg={bodyWeightKg}
            member={member}
            lit={lit}
            roomy={roomy}
            typing={typing}
            compact={typing && height - keyboardHeight < ROOM_TO_TYPE}
            onLight={light}
            onDemo={onDemoOf(exercise)}
          />
        );
      })}
    </View>
  );

  return (
    <View className="flex-1">
      {/* As high as the buttons in the screen's corners, which stand over this. */}
      {!typing && <View style={{ height: top + CORNERS }} />}
      {!typing && (
        <View className="flex-row items-center gap-2 px-4">
          <SetSteps
            linked
            next={next}
            position={positionOf(next)}
            since={underWay ? since : null}
            overdue={probablyDone}
            buttons={1 + Number(warmUps !== null) + Number(onAddSet !== null)}
          />
          <SetOptions next={next} warmUps={warmUps} onAddSet={onAddSet} onOptions={onOptions} />
        </View>
      )}
      <Arrival from={0.95} style={{ flex: 1 }}>
        {members.length > MOST_IN_SIGHT ? (
          <ScrollView className="flex-1" contentContainerClassName="grow" keyboardShouldPersistTaps="handled">
            {halves}
          </ScrollView>
        ) : (
          halves
        )}
      </Arrival>
      <View className="gap-2 px-4 pb-3 pt-1">
        {onFinish && !typing && <Button icon="flag-checkered" label="Finish" accessibilityLabel="Finish Session" onPress={onFinish} />}
        <SetActions
          next={next}
          underWay={underWay}
          probablyDone={probablyDone}
          turns={turns}
          hint={follows ? `Then ${exerciseNameOf(follows)}` : undefined}
          onDone={onDone}
          onStart={onStart}
        />
      </View>
    </View>
  );
}
