import { useEffect, useState, type ReactNode } from "react";
import { Animated, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spokenDuration } from "../../domain/duration";
import { restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import type { SessionExercise } from "../../data/sessions";
import type { WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
import { ExercisePhoto } from "../ExercisePhoto";
import { loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { useReducedMotion } from "../useReducedMotion";
import { DemoPhoto } from "./DemoPhoto";
import { Arrival } from "./Ground";
import { LateAlert } from "./LateAlert";
import { REST_REASON_TEXT } from "./restReason";
import { placeOf, type NextSet } from "./sessionSteps";
import { NextExercise, Transport, type Turns } from "./Transport";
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
/** How long the minutes take to go once there are none, and the seconds to the middle. */
const LAST_MINUTE_MS = 300;
/** How high a card of what comes next is at the least, in dp, so that the two kinds of it take one room. */
const CARD_HEIGHT = 104;

/**
 * Sized to the room there is, in dp, for the longest it will read, and each number in a place of its own width, so that nothing moves or
 * changes size as it counts. Left to itself the system shrinks a line that is too high until it cannot be read. Each unit is
 * a text of its own, as Android gives a line the height of a smaller text nested in it. In its last minute the minutes fade out
 * where they stand and the seconds glide to the middle.
 */
function Countdown({ rest, room }: { rest: Rest; room: number }) {
  const { width } = useWindowDimensions();
  // A rest that is held stands still.
  const now = useNow(rest.pausedAt === undefined ? rest.endsAt : null);
  const seconds = restRemainingSeconds(restTimerAt(rest, now), now);
  const whole = Math.ceil((rest.endsAt - rest.startedAt) / 1000);
  // "2m 0s" for its one second, so that "1m 59s" takes no other room.
  const parts = [...(whole >= 60 ? [{ count: Math.floor(seconds / 60), unit: "m" }] : []), { count: seconds % 60, unit: "s" }];
  const lastMinute = seconds < 60;
  const still = useReducedMotion();
  const [gone] = useState(() => new Animated.Value(lastMinute ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(gone, { toValue: lastMinute ? 1 : 0, duration: still ? 0 : LAST_MINUTE_MS, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [gone, lastMinute, still]);
  const digitsOf = (unit: string) => (unit === "m" ? String(Math.floor(whole / 60)).length : 2);
  const minutes = whole >= 60 ? digitsOf("m") * DIGIT_WIDTH + UNIT_WIDTH : 0;
  const widths = 2 * DIGIT_WIDTH + UNIT_WIDTH + minutes;
  const fitting = Math.floor(Math.min(room / COUNTDOWN_LINE, (width - 2 * SIDE) / widths));
  const size = Math.max(COUNTDOWN_LEAST, Math.min(COUNTDOWN_SIZE, fitting));
  return (
    <Animated.View
      testID="rest-timer"
      accessible
      accessibilityLabel={`Rest ${spokenDuration(seconds)}`}
      style={{ transform: [{ translateX: gone.interpolate({ inputRange: [0, 1], outputRange: [0, (-minutes * size) / 2] }) }] }}
      className="flex-row items-baseline justify-center"
    >
      {parts.map(({ count, unit }, i) => (
        <Animated.View
          key={unit}
          style={{
            marginLeft: i === 0 ? 0 : size * 0.1,
            opacity: unit === "m" ? gone.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) : 1,
          }}
          className="flex-row items-baseline"
        >
          <Text
            allowFontScaling={false}
            style={{
              fontSize: size,
              lineHeight: size * COUNTDOWN_LINE,
              letterSpacing: size * -0.045,
              fontVariant: ["tabular-nums"],
              minWidth: digitsOf(unit) * DIGIT_WIDTH * size,
            }}
            className="text-right font-display text-display text-text"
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
        </Animated.View>
      ))}
    </Animated.View>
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

/**
 * The next set as one card: its photo and, in large, what is lifted where the Exercise goes on, or the Exercise's name where it is
 * another one, which is a change of station.
 */
function NextCard({
  next: { exercise },
  place,
  numbers,
  comes,
  onDemo,
  onPeek,
}: Coming & { comes: "same" | "round" | "another"; onDemo: (() => void) | null; onPeek: () => void }) {
  const name = exerciseNameOf(exercise);
  const change = comes === "another";
  const [large, small] = comes === "same" && numbers ? [numbers, place] : [name, [place, numbers].filter(Boolean).join(" · ")];
  return (
    <View
      testID={change ? "next-station" : undefined}
      className="flex-row overflow-hidden rounded-card bg-surface"
      style={{ minHeight: CARD_HEIGHT }}
    >
      <View className={change ? "w-28" : "w-24"}>
        <DemoPhoto exerciseId={exercise.exerciseId} name={name} onDemo={onDemo} />
      </View>
      <PressArea
        testID="rest-next"
        accessibilityLabel={`Next${change ? " Exercise" : ""}, ${place.toLowerCase()}: ${[name, numbers].filter(Boolean).join(", ")}`}
        accessibilityHint="Shows the set while the rest runs on"
        onPress={onPeek}
        className="flex-1 flex-row items-center gap-2 py-3 pl-4 pr-3"
      >
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={change ? 2 : 1} adjustsFontSizeToFit={!change} className="font-display text-heading text-text">
            {large}
          </Text>
          <Text numberOfLines={2} className="font-strong text-body text-text-muted">
            {small}
          </Text>
        </View>
        <Icon name="chevron-right" color={colors["text-muted"]} />
      </PressArea>
    </View>
  );
}

/**
 * One of two ways to go on: the sign of what it does and what that is, on the Exercise's own photo put out enough to be read on. Both
 * read the same way, in the same room.
 */
function Way({
  testID,
  accessibilityLabel,
  accessibilityHint,
  exerciseId,
  icon,
  title,
  detail,
  onPress,
}: {
  testID: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  exerciseId: string | null;
  icon: IconName;
  title: string;
  detail: string | null;
  onPress: () => void;
}) {
  return (
    <PressArea
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      {...(accessibilityHint && { accessibilityHint })}
      onPress={onPress}
      className="flex-1 overflow-hidden rounded-card bg-surface"
    >
      {exerciseId && (
        <View pointerEvents="none" className="absolute inset-0">
          <ExercisePhoto exerciseId={exerciseId} />
        </View>
      )}
      <View style={{ minHeight: CARD_HEIGHT }} className={`justify-between px-3 py-2.5 ${exerciseId ? "bg-bg/70" : ""}`}>
        <Icon name={icon} />
        <View>
          <Text numberOfLines={1} adjustsFontSizeToFit className="font-strong text-body text-text">
            {title}
          </Text>
          {/* A line of its own also where there is nothing to say, so that the two titles stand at one height. */}
          <Text numberOfLines={1} className="font-body text-caption text-text">
            {detail ?? " "}
          </Text>
        </View>
      </View>
    </PressArea>
  );
}

/** An Exercise nobody planned the sets of goes on for as long as the user likes: another set and another Exercise, side by side. */
function EitherWay({
  next: { exercise },
  numbers,
  turns: { next: other, onNext },
  onPeek,
}: Pick<Coming, "next" | "numbers"> & { turns: Turns; onPeek: () => void }) {
  return (
    <View className="flex-row gap-3">
      <Way
        testID="rest-next"
        accessibilityLabel={["Another set", numbers].filter(Boolean).join(": ")}
        accessibilityHint="Shows the set while the rest runs on"
        exerciseId={exercise.exerciseId}
        icon="repeat"
        title="Another set"
        detail={numbers}
        onPress={onPeek}
      />
      <Way
        testID="rest-other-exercise"
        accessibilityLabel={other ? `Change to ${exerciseNameOf(other)}` : "Change to a new Exercise"}
        exerciseId={other && other.exerciseId}
        icon={other ? "skip-next" : "plus"}
        title={other ? "Next Exercise" : "New Exercise"}
        detail={other && exerciseNameOf(other)}
        onPress={onNext}
      />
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
  const { top } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [room, setRoom] = useState(Infinity);
  const { exercise, row } = next;
  const paused = rest.pausedAt !== undefined;
  const caption = paused ? "Paused" : rest.reason && REST_REASON_TEXT[rest.reason];
  const coming = {
    next,
    place: [placeOf(next), row.side].filter(Boolean).join(" · "),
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
          <Countdown rest={rest} room={room - CAPTION_LINE * fontScale} />
        </Arrival>
        {/* Its line stays where there is nothing to say, so that a pause moves nothing. */}
        <Text
          testID={caption ? "rest-caption" : undefined}
          numberOfLines={1}
          adjustsFontSizeToFit
          className={`text-center text-body text-text ${paused ? "font-strong" : "font-body"}`}
        >
          {caption ?? " "}
        </Text>
      </View>
      <View className="gap-3 px-4 pb-3">
        <LateAlert />
        {justLogged}
        {comes === "another" ? (
          <>
            <NextCard {...coming} comes="another" onDemo={onDemo} onPeek={onPeek} />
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
          <EitherWay next={next} numbers={coming.numbers} turns={turns} onPeek={onPeek} />
        ) : (
          <NextCard {...coming} comes={comes} onDemo={onDemo} onPeek={onPeek} />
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
          right={
            // Beside the way to a new Exercise, the way out.
            comes === "either" && !turns.next ? (
              <RoundButton look="plain" size="large" icon="flag-checkered" accessibilityLabel="Finish Session" onPress={onFinish} />
            ) : (
              <NextExercise {...turns} />
            )
          }
        >
          <Button variant="primary" size="player" bare icon="play" label="Start" accessibilityLabel="Start set" onPress={onStart} />
        </Transport>
      </View>
    </View>
  );
}
