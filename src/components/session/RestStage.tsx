import { useState, type ReactNode } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { durationParts, spokenDuration } from "../../domain/duration";
import { restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import type { SessionExercise } from "../../data/sessions";
import type { WeightUnit } from "../../domain/units";
import { requestExactAlarmAccess } from "../../notifications/session-notification";
import { ExerciseThumb } from "../ExercisePhoto";
import { loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { DemoPhoto } from "./DemoPhoto";
import { Arrival } from "./Ground";
import { REST_REASON_TEXT } from "./restReason";
import { placeOf, type NextSet } from "./sessionSteps";
import { NextExercise, Transport, type Turns } from "./Transport";
import { useAlertMayBeLate } from "./useAlertMayBeLate";
import { useNow } from "./useNow";

/** The countdown, in dp: read from the floor. */
const COUNTDOWN_SIZE = 112;
/** What a line of it takes, of its size. */
const COUNTDOWN_LINE = 1.05;
/** The smallest it gets where there is little room above the cards. */
const COUNTDOWN_LEAST = 40;
/** What the line under it takes at the usual text size, in dp. */
const CAPTION_LINE = 28;
/** What is left free at either side of the screen, in dp. */
const SIDE = 16;
/** What the buttons in the screen's corners take at its top, in dp. */
const CORNERS = 60;

/** How wide the digits and the units are drawn, in dp for each dp of the digits' size. */
const DIGIT_WIDTH = 0.6;
const UNIT_WIDTH = 0.36;
/** The size of a unit, of its number's. */
const UNIT_SIZE = 0.36;
/** The largest text scale of a tile that is one of three, where a longer word would break. */
const TILE_MAX_SCALE = 1.1;

/**
 * Sized to the room there is, in dp: left to itself the system shrinks a line that is too high until it cannot be read. Each unit is
 * a text of its own, as Android gives a line the height of a smaller text nested in it.
 */
function Countdown({ rest, room }: { rest: Rest; room: number }) {
  const { width } = useWindowDimensions();
  // A rest that is held stands still.
  const now = useNow(rest.pausedAt === undefined ? rest.endsAt : null);
  const seconds = restRemainingSeconds(restTimerAt(rest, now), now);
  const parts = durationParts(seconds);
  const widths = parts.reduce((sum, { count }) => sum + String(count).length * DIGIT_WIDTH + UNIT_WIDTH, 0);
  const fitting = Math.floor(Math.min(room / COUNTDOWN_LINE, (width - 2 * SIDE) / widths));
  const size = Math.max(COUNTDOWN_LEAST, Math.min(COUNTDOWN_SIZE, fitting));
  return (
    <View
      testID="rest-timer"
      accessible
      accessibilityLabel={`Rest ${spokenDuration(seconds)}`}
      className="flex-row items-baseline justify-center"
    >
      {parts.map(({ count, unit }, i) => (
        <View key={unit} style={{ marginLeft: i === 0 ? 0 : size * 0.1 }} className="flex-row items-baseline">
          <Text
            allowFontScaling={false}
            style={{ fontSize: size, lineHeight: size * COUNTDOWN_LINE, letterSpacing: size * -0.045, fontVariant: ["tabular-nums"] }}
            className="font-display text-display text-text"
          >
            {count}
          </Text>
          <Text
            allowFontScaling={false}
            style={{ fontSize: size * UNIT_SIZE, lineHeight: size * UNIT_SIZE * 1.2, letterSpacing: 0 }}
            className="font-display text-display text-text"
          >
            {unit}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** One line saying which set comes, under what says of which Exercise. */
interface Coming {
  next: NextSet;
  /** Which set it is, e.g. "Set 2 of 3". */
  place: string;
  /** What it lifts, as far as that is known. */
  numbers: string | null;
}

/** Another Exercise comes next: a change of station, so its photo and its name are what is seen. */
function OtherExercise({
  next: { exercise },
  place,
  numbers,
  onDemo,
  onPeek,
}: Coming & { onDemo: (() => void) | null; onPeek: () => void }) {
  const name = exerciseNameOf(exercise);
  return (
    <View testID="next-station" className="flex-row overflow-hidden rounded-card bg-surface" style={{ minHeight: 112 }}>
      <View className="w-28">
        <DemoPhoto exerciseId={exercise.exerciseId} name={name} onDemo={onDemo} />
      </View>
      <PressArea
        testID="rest-next"
        accessibilityLabel={`Next Exercise, ${place.toLowerCase()}: ${[name, numbers].filter(Boolean).join(", ")}`}
        accessibilityHint="Shows the set while the rest runs on"
        onPress={onPeek}
        className="flex-1 justify-center p-3"
      >
        <Text className="font-strong text-caption text-text-muted">Next Exercise</Text>
        <Text numberOfLines={2} className="font-display text-heading text-text">
          {name}
        </Text>
        <Text numberOfLines={2} className="font-body text-caption text-text-muted">
          {[place, numbers].filter(Boolean).join(" · ")}
        </Text>
      </PressArea>
    </View>
  );
}

/** The next set of the same Exercise, or of the Superset it is in. */
function SameExercise({
  next: { exercise },
  place,
  numbers,
  named,
  onDemo,
  onPeek,
}: Coming & { named: boolean; onDemo: (() => void) | null; onPeek: () => void }) {
  const name = exerciseNameOf(exercise);
  return (
    <View className="flex-row items-center rounded-card bg-surface p-2">
      <View className="h-12 w-12 overflow-hidden rounded-cell">
        <DemoPhoto exerciseId={exercise.exerciseId} name={name} onDemo={onDemo} />
      </View>
      <PressArea
        testID="rest-next"
        accessibilityLabel={`Next, ${place.toLowerCase()}: ${[name, numbers].filter(Boolean).join(", ")}`}
        accessibilityHint="Shows the set while the rest runs on"
        onPress={onPeek}
        className="flex-1 justify-center pl-3"
      >
        <Text numberOfLines={1} className="font-body text-caption text-text-muted">
          {[`Next, ${place.toLowerCase()}`, named ? name : null].filter(Boolean).join(" · ")}
        </Text>
        <Text numberOfLines={1} className="font-strong text-row text-text">
          {numbers ?? name}
        </Text>
      </PressArea>
    </View>
  );
}

/**
 * An Exercise nobody planned the sets of goes on for as long as the user likes: another set and another Exercise, side by side, and
 * the end of the Session where no other Exercise waits.
 */
function EitherWay({
  numbers,
  turns,
  onPeek,
  onFinish,
}: {
  numbers: string | null;
  turns: Turns;
  onPeek: () => void;
  onFinish: () => void;
}) {
  const { next: other, onNext } = turns;
  return (
    <View className="flex-row gap-2">
      <PressArea
        testID="rest-next"
        accessibilityLabel={["Another set", numbers].filter(Boolean).join(": ")}
        accessibilityHint="Shows the set while the rest runs on"
        onPress={onPeek}
        className="min-h-20 flex-1 justify-center gap-0.5 rounded-card bg-surface p-2"
      >
        <Icon name="repeat" />
        <Text maxFontSizeMultiplier={TILE_MAX_SCALE} className="font-strong text-body text-text">
          Another set
        </Text>
        {numbers && (
          <Text numberOfLines={1} adjustsFontSizeToFit className="font-body text-caption text-text-muted">
            {numbers}
          </Text>
        )}
      </PressArea>
      <PressArea
        testID="rest-other-exercise"
        accessibilityLabel={other ? `Change to ${exerciseNameOf(other)}` : "Change to a new Exercise"}
        onPress={onNext}
        className="min-h-20 flex-1 justify-center gap-0.5 rounded-card bg-surface p-2"
      >
        {other ? <ExerciseThumb exerciseId={other.exerciseId} size="tiny" /> : <Icon name="plus" />}
        <Text maxFontSizeMultiplier={TILE_MAX_SCALE} className="font-strong text-body text-text">
          {other ? "Next Exercise" : "New Exercise"}
        </Text>
        {other && (
          <Text numberOfLines={1} className="font-body text-caption text-text-muted">
            {exerciseNameOf(other)}
          </Text>
        )}
      </PressArea>
      {!other && (
        <PressArea
          accessibilityLabel="Finish Session"
          onPress={onFinish}
          className="min-h-20 flex-1 justify-center gap-0.5 rounded-card bg-surface p-2"
        >
          <Icon name="flag-checkered" />
          <Text maxFontSizeMultiplier={TILE_MAX_SCALE} className="font-strong text-body text-text">
            Finish
          </Text>
        </PressArea>
      )}
    </View>
  );
}

/**
 * The rest between two sets, filling the screen: a countdown to be read from the floor over a ground that drains with it, how the set
 * just logged went, and what comes next: a set of the same Exercise, or another Exercise, which looks like the change it is.
 */
export function RestStage({
  rest,
  next,
  comes,
  unit,
  turns,
  justLogged,
  onDemo,
  onPause,
  onStart,
  onPeek,
  onAnotherSet,
  nothingPlanned,
  onFinish,
}: {
  rest: Rest;
  next: NextSet;
  /**
   * What comes after the rest: the `same` Exercise's next set, the next `round` of a Superset, another set or another Exercise as the
   * user likes (`either`), or a change to `another` Exercise.
   */
  comes: "same" | "round" | "either" | "another";
  unit: WeightUnit;
  turns: Turns;
  /** The set the rest follows; null where that is not known. */
  justLogged: ReactNode;
  onDemo: (() => void) | null;
  /** Holds the rest, or lets it run on. */
  onPause: () => void;
  /** Ends the rest. */
  onStart: () => void;
  /** Shows the next set while the rest runs on. */
  onPeek: () => void;
  /** Stays with the Exercise just done, where nobody planned how many sets it has; null where it has none left. */
  onAnotherSet: { of: SessionExercise; go: () => void } | null;
  /** Whether every set planned is done, so that the Session may as well end here. */
  nothingPlanned: boolean;
  onFinish: () => void;
}) {
  const alertMayBeLate = useAlertMayBeLate();
  const { top } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [room, setRoom] = useState(Infinity);
  const { exercise, row } = next;
  const paused = rest.pausedAt !== undefined;
  const caption = paused ? "Paused" : rest.reason && REST_REASON_TEXT[rest.reason];
  const coming = {
    next,
    place: [placeOf(next.rows, row), row.side].filter(Boolean).join(" · "),
    numbers: row.problems.length === 0 ? loadAndAmountText(row.entry, exercise.loadType, unit) : null,
  };
  return (
    <View className="flex-1">
      {/* As high as the buttons in the screen's corners, which stand over this. */}
      <View style={{ height: top + CORNERS }} />
      <View
        testID="rest-room"
        onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.height)}
        className="flex-1 justify-center gap-1 px-4"
      >
        <Arrival>
          <Countdown rest={rest} room={room - (caption ? CAPTION_LINE * fontScale : 0)} />
        </Arrival>
        {caption && (
          <Text testID="rest-caption" className={`text-center text-body text-text ${paused ? "font-strong" : "font-body"}`}>
            {caption}
          </Text>
        )}
      </View>
      <View className="gap-3 px-4 pb-3">
        {alertMayBeLate && (
          <PressArea accessibilityLabel="Allow exact alarms" onPress={requestExactAlarmAccess} className="py-2">
            <Text className="text-center font-strong text-caption text-warning">The alert may be late. Allow exact alarms</Text>
          </PressArea>
        )}
        {justLogged}
        {comes === "another" ? (
          <>
            <OtherExercise {...coming} onDemo={onDemo} onPeek={onPeek} />
            {(onAnotherSet || nothingPlanned) && (
              <View className="flex-row gap-2">
                {onAnotherSet && (
                  <View className="flex-1">
                    <Button
                      icon="repeat"
                      label="Another set"
                      accessibilityLabel={`Another set of ${exerciseNameOf(onAnotherSet.of)}`}
                      onPress={onAnotherSet.go}
                    />
                  </View>
                )}
                {nothingPlanned && (
                  <View className="flex-1">
                    <Button icon="flag-checkered" label="Finish" accessibilityLabel="Finish Session" onPress={onFinish} />
                  </View>
                )}
              </View>
            )}
          </>
        ) : comes === "either" ? (
          <EitherWay numbers={coming.numbers} turns={turns} onPeek={onPeek} onFinish={onFinish} />
        ) : (
          <SameExercise {...coming} named={comes === "round"} onDemo={onDemo} onPeek={onPeek} />
        )}
        <Transport
          left={
            <RoundButton
              look="plain"
              size="large"
              // Not ▶, which is Start beside it.
              icon={paused ? "timer-play-outline" : "pause"}
              accessibilityLabel={paused ? "Continue rest" : "Pause rest"}
              onPress={onPause}
            />
          }
          right={<NextExercise {...turns} />}
          {...(comes !== "either" && { turns })}
        >
          <Button variant="primary" size="player" icon="play" label="Start" accessibilityLabel="Start set" onPress={onStart} />
        </Transport>
      </View>
    </View>
  );
}
