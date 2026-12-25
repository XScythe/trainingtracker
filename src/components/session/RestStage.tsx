import { useEffect, useMemo, useState } from "react";
import { Animated, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionExercise } from "../../data/sessions";
import { compareSet } from "../../domain/live-comparison";
import { durationParts, spokenDuration } from "../../domain/duration";
import { REST_ADJUSTMENT_SECONDS, restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import type { Kg, WeightUnit } from "../../domain/units";
import { requestExactAlarmAccess } from "../../notifications/session-notification";
import { colors } from "../../theme";
import { ExerciseThumb } from "../ExercisePhoto";
import { recordText } from "../recordFormat";
import { loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { Scale } from "../ui/Scale";
import { REST_REASON_TEXT } from "./restReason";
import { guidanceText } from "./guidanceText";
import { liveRecords, placeOf, type GuidedSets, type NextSet, type sessionView } from "./sessionSteps";
import type { Past } from "./sessionStore";
import { comparisonTexts, type LoggedRow } from "./setRows";
import { useAlertMayBeLate } from "./useAlertMayBeLate";
import { useNow } from "./useNow";

type ViewedExercise = ReturnType<typeof sessionView>["exercises"][number];

/** The countdown, in dp: read from the floor. */
const COUNTDOWN_SIZE = 112;
/** What a line of it takes, of its size. */
const COUNTDOWN_LINE = 1.05;
/** The smallest it gets where there is little room above the cards. */
const COUNTDOWN_LEAST = 40;
/** What the line under it takes at the usual text size, in dp. */
const CAPTION_LINE = 28;
/** Below this height, in dp, the answer's line takes the place of the Personal Record read before it. */
const TALL_ENOUGH = 700;
/** What is left free at either side of the screen, in dp. */
const SIDE = 16;
/** What the buttons in the screen's corners take at its top, in dp. */
const CORNERS = 60;
/** How long the fill takes to rise as the rest begins, or to the new height when it is made longer or shorter. */
const RISE_MS = 350;
const EASE_OUT = (t: number) => 1 - (1 - t) ** 3;
const LINEAR = (t: number) => t;
/** The RIR offered here, which one press says; the set's own sheet has the rest. */
const QUICK_RIRS = [0, 1, 2, 3, 4];
const MOST_QUICK_RIR = 4;

/** The rest as the screen's own background: full as it starts, and empty when it is over. */
function RestFill({ rest: { startedAt, endsAt } }: { rest: Rest }) {
  const { height } = useWindowDimensions();
  const [level] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const left = endsAt - Date.now();
    const rise = Math.min(RISE_MS, Math.max(0, left));
    const animation = Animated.sequence([
      Animated.timing(level, {
        toValue: Math.max(0, left - rise) / Math.max(1, endsAt - startedAt),
        duration: rise,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
      Animated.timing(level, { toValue: 0, duration: Math.max(0, left - rise), easing: LINEAR, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [level, startedAt, endsAt]);
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" className="absolute inset-0 overflow-hidden">
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: colors.rest,
            transform: [{ translateY: level.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }],
          },
        ]}
      />
    </View>
  );
}

/** How wide the digits and the units are drawn, in dp for each dp of the digits' size. */
const DIGIT_WIDTH = 0.6;
const UNIT_WIDTH = 0.36;
/** The size of a unit, of its number's. */
const UNIT_SIZE = 0.36;

/**
 * Sized to the room there is, in dp: left to itself the system shrinks a line that is too high until it cannot be read. Each unit is
 * a text of its own, as Android gives a line the height of a smaller text nested in it.
 */
function Countdown({ rest, room }: { rest: Rest; room: number }) {
  const { width } = useWindowDimensions();
  const now = useNow(rest.endsAt);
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

/** What the answer makes of the sets still to do, and the button that puts it into them. */
function Guidance({ guided, unit, name, onFollow }: { guided: GuidedSets; unit: WeightUnit; name: string; onFollow: () => void }) {
  const { typed, rows } = guided;
  const to = typed && ("load" in typed ? `${typed.load} ${unit}` : `${typed.amount} reps`);
  return (
    <View className="flex-row items-center gap-2 pl-1 pt-1">
      <Text testID="set-guidance" accessibilityLiveRegion="polite" className="flex-1 font-body text-body text-text">
        {guidanceText(guided, to)}
      </Text>
      {to && rows.length > 0 && <Button label={`Use ${to}`} name={`after ${name}`} onPress={onFollow} />}
    </View>
  );
}

/** The set the rest follows: what it was against last time, the record it set, and how hard it was, which the rest adapts to. */
function JustLogged({
  exercise,
  row,
  guided,
  past,
  session,
  unit,
  onRir,
  onFollow,
  onUndo,
}: {
  exercise: SessionExercise;
  row: LoggedRow;
  guided: GuidedSets | null;
  past: Past;
  session: { sessionId: string; startedAt: number; bodyWeightKg: Kg | null };
  unit: WeightUnit;
  onRir: (rir: number | null) => void;
  onFollow: (guided: GuidedSets) => void;
  onUndo: () => void;
}) {
  const { height } = useWindowDimensions();
  const { log } = row;
  const { loadType } = exercise;
  const { sessionId, startedAt, bodyWeightKg } = session;
  const comparison = compareSet({ ...log, loadType }, row.previous ?? null, bodyWeightKg);
  const compared = comparison && comparisonTexts(comparison, unit);
  const [record] = useMemo(
    () => liveRecords(exercise, past, { sessionId, startedAt, bodyWeightKg }).get(log.id) ?? [],
    [exercise, past, sessionId, startedAt, bodyWeightKg, log.id],
  );
  const name = `set ${row.number} ${exerciseNameOf(exercise)}`;
  // The last one stands for every RIR from it up, which the set's own sheet tells apart.
  const said = log.rir === null ? null : Math.min(log.rir, MOST_QUICK_RIR);
  return (
    <View testID="just-logged" className="gap-2 rounded-card bg-surface p-3">
      <View className="flex-row items-center justify-between gap-2 pl-1">
        <View className="flex-1">
          <Text numberOfLines={1} className="font-strong text-row text-text">
            {loadAndAmountText(log, loadType, unit)}
          </Text>
          {compared && (
            <Text
              testID="set-comparison"
              accessibilityLabel={`${compared.spoken} against last time`}
              className={`font-strong text-caption ${comparison.verdict === "better" ? "text-accent" : "text-text-muted"}`}
            >
              {compared.short === "same" ? "Same as last time" : `${compared.short} on last time`}
            </Text>
          )}
          {record && (guided === null || height >= TALL_ENOUGH) && (
            <Text testID="set-personal-record" accessibilityLiveRegion="polite" className="font-strong text-caption text-accent">
              {`Personal Record. ${recordText(record, loadType, unit)}`}
            </Text>
          )}
        </View>
        <RoundButton look="plain" icon="undo-variant" accessibilityLabel={`Undo ${name}`} onPress={onUndo} />
      </View>
      {log.setType !== "warm-up" && log.measure === "reps" && (
        <View className="gap-1">
          <Text className="pl-1 font-body text-caption text-text-muted">How many more reps could you have done?</Text>
          <Scale
            stages={QUICK_RIRS.map((rir) => ({
              value: rir,
              text: rir === MOST_QUICK_RIR ? `${rir}+` : String(rir),
              accessibilityLabel: `RIR ${rir} ${name}`,
            }))}
            selected={said}
            onChoose={(rir) => onRir(rir === said ? null : rir)}
          />
          {guided && <Guidance guided={guided} unit={unit} name={name} onFollow={() => onFollow(guided)} />}
        </View>
      )}
    </View>
  );
}

/**
 * The rest between two sets, filling the screen: a countdown to be read from the floor over a fill that drains with it, how the set
 * just logged went, and the set that comes next, which a press opens to put its numbers right meanwhile.
 */
export function RestStage({
  rest,
  view,
  next,
  pastOf,
  session,
  unit,
  onAdjust,
  onStart,
  onPeek,
  onRir,
  guide,
  onFollow,
  onUndo,
}: {
  rest: Rest;
  view: ReturnType<typeof sessionView>;
  next: NextSet;
  pastOf: (exercise: SessionExercise) => Past;
  session: { sessionId: string; startedAt: number; bodyWeightKg: Kg | null };
  unit: WeightUnit;
  onAdjust: (seconds: number) => void;
  /** Ends the rest. */
  onStart: () => void;
  /** Shows the next set while the rest runs on. */
  onPeek: () => void;
  onRir: (log: LoggedRow["log"], rir: number | null) => void;
  /** What the set just logged says of the ones after it. */
  guide: (of: ViewedExercise, row: LoggedRow) => GuidedSets | null;
  onFollow: (of: ViewedExercise, guided: GuidedSets) => void;
  onUndo: (exercise: SessionExercise, log: LoggedRow["log"]) => void;
}) {
  const alertMayBeLate = useAlertMayBeLate();
  const { top } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [room, setRoom] = useState(Infinity);
  const logged = view.exercises.flatMap((of) =>
    of.rows.flatMap((row) => (row.kind === "logged" && row.log.recordedAt === rest.startedAt ? [{ of, exercise: of.exercise, row }] : [])),
  )[0];
  const { exercise, row } = next;
  const nextText = row.problems.length === 0 ? loadAndAmountText(row.entry, exercise.loadType, unit) : exerciseNameOf(exercise);
  const place = [placeOf(next.rows, row).toLowerCase(), row.side].filter(Boolean).join(" · ");
  const adjust = (label: string, accessibilityLabel: string, seconds: number) => (
    <View className="flex-1">
      <Button size="large" label={label} accessibilityLabel={accessibilityLabel} onPress={() => onAdjust(seconds)} />
    </View>
  );
  return (
    <View className="flex-1 bg-rest/40">
      <RestFill rest={rest} />
      {/* As high as the buttons in the screen's corners, which stand over this. */}
      <View style={{ height: top + CORNERS }} />
      <View
        testID="rest-room"
        onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.height)}
        className="flex-1 justify-center gap-1 px-4"
      >
        <Countdown rest={rest} room={room - (rest.reason ? CAPTION_LINE * fontScale : 0)} />
        {rest.reason && (
          <Text testID="rest-caption" className="text-center font-body text-body text-text">
            {REST_REASON_TEXT[rest.reason]}
          </Text>
        )}
      </View>
      <View className="gap-3 px-4 pb-4">
        {alertMayBeLate && (
          <PressArea accessibilityLabel="Allow exact alarms" onPress={requestExactAlarmAccess} className="py-2">
            <Text className="text-center font-strong text-caption text-warning">The alert may be late. Allow exact alarms</Text>
          </PressArea>
        )}
        {logged && (
          <JustLogged
            exercise={logged.exercise}
            row={logged.row}
            guided={guide(logged.of, logged.row)}
            past={pastOf(logged.exercise)}
            session={session}
            unit={unit}
            onRir={(rir) => onRir(logged.row.log, rir)}
            onFollow={(guided) => onFollow(logged.of, guided)}
            onUndo={() => onUndo(logged.exercise, logged.row.log)}
          />
        )}
        <PressArea
          testID="rest-next"
          accessibilityLabel={`Next, ${place}: ${exerciseNameOf(exercise)}, ${nextText}`}
          accessibilityHint="Shows the set while the rest runs on"
          onPress={onPeek}
          className="flex-row items-center gap-3 rounded-card bg-surface p-2.5"
        >
          <ExerciseThumb exerciseId={exercise.exerciseId} />
          <View className="flex-1">
            <Text numberOfLines={1} className="font-body text-caption text-text-muted">{`Next, ${place}`}</Text>
            <Text numberOfLines={1} className="font-strong text-row text-text">
              {nextText}
            </Text>
            {logged?.exercise.id !== exercise.id && row.problems.length === 0 && (
              <Text numberOfLines={1} className="font-body text-caption text-text-muted">
                {exerciseNameOf(exercise)}
              </Text>
            )}
          </View>
        </PressArea>
        <View testID="rest-timer-controls" className="flex-row gap-2">
          {adjust("−15s", "Subtract 15 seconds", -REST_ADJUSTMENT_SECONDS)}
          <View style={{ flex: 1.6 }}>
            <Button variant="primary" size="large" label="Start set" onPress={onStart} />
          </View>
          {adjust("+15s", "Add 15 seconds", REST_ADJUSTMENT_SECONDS)}
        </View>
      </View>
    </View>
  );
}
