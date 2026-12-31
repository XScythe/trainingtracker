import { useEffect, useState, type ReactNode } from "react";
import { Animated, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spokenDuration } from "../../domain/duration";
import { restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import type { SessionExercise } from "../../data/sessions";
import type { WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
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
import { placeOf, type NextSet } from "./liveSessionModule";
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
  // "2m 00s" for its one second, so that "1m 59s" takes no other room.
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
              // A last digit alone takes its own room and no more, so that it stands in the middle.
              minWidth: (lastMinute && count < 10 ? 1 : digitsOf(unit)) * DIGIT_WIDTH * size,
            }}
            className="text-right font-display text-display text-text"
          >
            {/* "1m 05s": a gap before a single digit beside the minutes reads as something missing. */}
            {unit === "s" && !lastMinute ? String(count).padStart(2, "0") : count}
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

/** What the card of the next set is headed with, and its sign: whether the Exercise goes on is told before which set it is. */
const COMES = {
  same: { icon: "repeat", text: "Next set" },
  round: { icon: "link-variant", text: "Next in Superset" },
  beyond: { icon: "plus", text: "Extra set" },
  another: { icon: "skip-next", text: "Next Exercise" },
} as const;

/**
 * What Start begins, and Start itself, on one card, so that there is no question what the button does: on a bright pill, as the set under
 * way has one, whether that is a set of the same Exercise or a change of station; its photo and, in large, what is lifted where the
 * Exercise goes on, or the Exercise's name where it is another one. A press on it opens the set to change its numbers.
 */
function NextCard({
  next: { exercise },
  place,
  numbers,
  comes,
  onDemo,
  onPeek,
  children,
}: Coming & { comes: keyof typeof COMES; onDemo: (() => void) | null; onPeek: () => void; children: ReactNode }) {
  const name = exerciseNameOf(exercise);
  const change = comes === "another";
  const goesOn = comes === "same" || comes === "beyond";
  const { icon, text } = COMES[comes];
  // One short fact each: the button names the set, and an Exercise that goes on is the one just done.
  const [large, small] = goesOn && numbers ? [numbers, place] : [name, numbers ?? place];
  return (
    // Wider than the cards above by its padding, so that its buttons stand where those of the set do.
    <View testID={change ? "next-station" : undefined} className="-mx-2 gap-2 rounded-card bg-surface p-2">
      <View className="flex-row" style={{ minHeight: CARD_HEIGHT }}>
        <View className="w-24 overflow-hidden rounded-control">
          <DemoPhoto exerciseId={exercise.exerciseId} name={name} onDemo={onDemo} />
        </View>
        <PressArea
          testID="rest-next"
          accessibilityLabel={`${text}, ${place.toLowerCase()}: ${[name, numbers].filter(Boolean).join(", ")}`}
          accessibilityHint="Shows the set while the rest runs on"
          onPress={onPeek}
          className="flex-1 flex-row items-center gap-2 pl-3 pr-2"
        >
          <View className="flex-1 gap-0.5">
            <View className="mb-1 flex-row items-center gap-1 self-start rounded-full bg-chosen px-2.5 py-0.5">
              <Icon name={icon} size={16} color={colors["on-chosen"]} />
              <Text testID="rest-comes" numberOfLines={1} className="font-strong text-caption text-on-chosen">
                {text}
              </Text>
            </View>
            <Text numberOfLines={change ? 2 : 1} adjustsFontSizeToFit={!change} className="font-display text-heading text-text">
              {large}
            </Text>
            <Text numberOfLines={1} className="font-body text-body text-text-muted">
              {small}
            </Text>
          </View>
          <Icon name="pencil-outline" size={20} color={colors["text-muted"]} />
        </PressArea>
      </View>
      {children}
    </View>
  );
}

/** A quieter way to go on than Start. */
interface Way {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}

/** The ways beside what Start begins, small and without a ground over its card, so that none is taken for what comes by itself. */
function OtherWays({ ways }: { ways: readonly Way[] }) {
  return (
    ways.length > 0 && (
      // Their press areas reach into the gaps around them.
      <View className="-my-2.5 flex-row justify-center gap-2">
        {ways.map((way) => (
          <Button key={way.label} size="link" {...way} />
        ))}
      </View>
    )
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
   * What comes after the rest: the `same` Exercise's next set, the next `round` of a Superset, one more set `beyond` those planned, or a
   * change to `another` Exercise.
   */
  comes: keyof typeof COMES;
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
  /** Stays with the Exercise just done for one more set; null where that comes anyway. */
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
  // Beside the way to a new Exercise, which would stand there, the way out.
  const finishBeside = comes === "beyond" && !turns.next;
  const ways: Way[] = [
    ...(onAnotherSet
      ? [
          {
            icon: "plus" as const,
            label: "Extra set",
            accessibilityLabel: `Extra set of ${exerciseNameOf(onAnotherSet.of)}`,
            onPress: onAnotherSet.go,
          },
        ]
      : []),
    // Back from the set added, or on from an Exercise nobody planned the end of.
    ...(comes === "beyond"
      ? [
          {
            icon: turns.next ? ("skip-next" as const) : ("dumbbell" as const),
            label: turns.next ? "Next Exercise" : "New Exercise",
            accessibilityLabel: turns.next ? `Change to ${exerciseNameOf(turns.next)}` : "Change to a new Exercise",
            onPress: turns.onNext,
          },
        ]
      : []),
    ...(nothingPlanned && !finishBeside
      ? [{ icon: "flag-checkered" as const, label: "Finish", accessibilityLabel: "Finish Session", onPress: onFinish }]
      : []),
  ];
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
      <View className="gap-3 px-4 pb-1">
        <LateAlert />
        {justLogged}
        <OtherWays ways={ways} />
        <NextCard {...coming} comes={comes} onDemo={onDemo} onPeek={onPeek}>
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
              finishBeside ? (
                <RoundButton look="plain" size="large" icon="flag-checkered" accessibilityLabel="Finish Session" onPress={onFinish} />
              ) : (
                <NextExercise {...turns} />
              )
            }
          >
            {/* Which set, in the words of the pill that the set under way has. */}
            <Button
              variant="primary"
              size="player"
              icon="play"
              label={placeOf(next).replace(/ of .*$/, "")}
              accessibilityLabel="Start set"
              onPress={onStart}
            />
          </Transport>
        </NextCard>
      </View>
    </View>
  );
}
