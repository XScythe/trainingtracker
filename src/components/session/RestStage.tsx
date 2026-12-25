import { useEffect, useMemo, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionExercise } from "../../data/sessions";
import { compareSet } from "../../domain/live-comparison";
import { REST_ADJUSTMENT_SECONDS, restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import type { Kg, WeightUnit } from "../../domain/units";
import { requestExactAlarmAccess } from "../../notifications/session-notification";
import { colors } from "../../theme";
import { ExerciseThumb } from "../ExercisePhoto";
import { recordText } from "../recordFormat";
import { loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { restText } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { REST_REASON_TEXT } from "./restReason";
import { liveRecords, placeOf, type NextSet, type sessionView } from "./sessionSteps";
import type { Past } from "./sessionStore";
import { comparisonTexts, type LoggedRow } from "./setRows";
import { useAlertMayBeLate } from "./useAlertMayBeLate";
import { useNow } from "./useNow";

/** The countdown, in dp: read from the floor. */
const COUNTDOWN_SIZE = 112;
/** What the buttons in the screen's corners take at its top, in dp. */
const CORNERS = 60;
/** How long the fill takes to rise as the rest begins, or to the new height when it is made longer or shorter. */
const RISE_MS = 350;
const EASE_OUT = (t: number) => 1 - (1 - t) ** 3;
const LINEAR = (t: number) => t;
/** The RIR offered here, which one press says; the set's own sheet has the rest. */
const QUICK_RIRS = [0, 1, 2, 3, 4];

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
            backgroundColor: colors.tonal,
            transform: [{ translateY: level.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }],
          },
        ]}
      />
    </View>
  );
}

function Countdown({ rest }: { rest: Rest }) {
  const now = useNow(rest.endsAt);
  const time = restText(restRemainingSeconds(restTimerAt(rest, now), now));
  return (
    <Text
      testID="rest-timer"
      accessibilityLabel={`Rest ${time}`}
      numberOfLines={1}
      adjustsFontSizeToFit
      allowFontScaling={false}
      style={{ fontSize: COUNTDOWN_SIZE, lineHeight: COUNTDOWN_SIZE * 1.05, letterSpacing: -5, fontVariant: ["tabular-nums"] }}
      className="text-center font-display text-display text-text"
    >
      {time}
    </Text>
  );
}

/** The set the rest follows: what it was against last time, the record it set, and how hard it was, which the rest adapts to. */
function JustLogged({
  exercise,
  row,
  past,
  session,
  unit,
  onRir,
  onUndo,
}: {
  exercise: SessionExercise;
  row: LoggedRow;
  past: Past;
  session: { sessionId: string; startedAt: number; bodyWeightKg: Kg | null };
  unit: WeightUnit;
  onRir: (rir: number | null) => void;
  onUndo: () => void;
}) {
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
  return (
    <View testID="just-logged" className="gap-2 rounded-card bg-surface p-3">
      <View className="flex-row items-center justify-between gap-2 pl-1">
        <View className="flex-1">
          <Text numberOfLines={1} className="font-strong text-row text-text">
            {loadAndAmountText(log, loadType, unit)}
          </Text>
          {record ? (
            <Text testID="set-personal-record" accessibilityLiveRegion="polite" className="font-strong text-caption text-accent">
              {`Personal Record. ${recordText(record, loadType, unit)}`}
            </Text>
          ) : (
            compared && (
              <Text
                testID="set-comparison"
                accessibilityLabel={`${compared.spoken} against last time`}
                className={`font-strong text-caption ${comparison.verdict === "better" ? "text-accent" : "text-text-muted"}`}
              >
                {compared.short === "same" ? "Same as last time" : `${compared.short} on last time`}
              </Text>
            )
          )}
        </View>
        <Button label="Undo" name={name} onPress={onUndo} />
      </View>
      {log.setType !== "warm-up" && log.measure === "reps" && (
        <View className="gap-1">
          <Text className="pl-1 font-body text-caption text-text-muted">Reps left in reserve</Text>
          <View className="flex-row justify-between">
            {QUICK_RIRS.map((rir) => (
              <Chip
                key={rir}
                label={String(rir)}
                accessibilityLabel={`RIR ${rir} ${name}`}
                selected={log.rir === rir}
                onPress={() => onRir(log.rir === rir ? null : rir)}
              />
            ))}
          </View>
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
  onUndo: (exercise: SessionExercise, log: LoggedRow["log"]) => void;
}) {
  const alertMayBeLate = useAlertMayBeLate();
  const { top } = useSafeAreaInsets();
  const logged = view.exercises.flatMap(({ exercise, rows }) =>
    rows.flatMap((row) => (row.kind === "logged" && row.log.recordedAt === rest.startedAt ? [{ exercise, row }] : [])),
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
    <View className="flex-1">
      <RestFill rest={rest} />
      {/* As high as the buttons in the screen's corners, which stand over this. */}
      <View style={{ height: top + CORNERS }} />
      <View className="flex-1 justify-center gap-1 px-4">
        <Countdown rest={rest} />
        {rest.reason && (
          <Text testID="rest-caption" className="text-center font-body text-body text-text">
            {REST_REASON_TEXT[rest.reason]}
          </Text>
        )}
      </View>
      <View className="gap-3 px-4 pb-4">
        {alertMayBeLate && (
          <Pressable accessibilityRole="button" accessibilityLabel="Allow exact alarms" onPress={requestExactAlarmAccess} className="py-2">
            <Text className="text-center font-strong text-caption text-warning">The alert may be late. Allow exact alarms</Text>
          </Pressable>
        )}
        {logged && (
          <JustLogged
            {...logged}
            past={pastOf(logged.exercise)}
            session={session}
            unit={unit}
            onRir={(rir) => onRir(logged.row.log, rir)}
            onUndo={() => onUndo(logged.exercise, logged.row.log)}
          />
        )}
        <Pressable
          testID="rest-next"
          accessibilityRole="button"
          accessibilityLabel={`Next, ${place}: ${exerciseNameOf(exercise)}, ${nextText}`}
          accessibilityHint="Shows the set while the rest runs on"
          onPress={onPeek}
          className="flex-row items-center gap-3 rounded-card bg-surface p-2.5 active:opacity-80"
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
        </Pressable>
        <View testID="rest-timer-controls" className="flex-row gap-2">
          {adjust("−15", "Subtract 15 seconds", -REST_ADJUSTMENT_SECONDS)}
          <View style={{ flex: 1.6 }}>
            <Button variant="primary" size="large" label="Start set" onPress={onStart} />
          </View>
          {adjust("+15", "Add 15 seconds", REST_ADJUSTMENT_SECONDS)}
        </View>
      </View>
    </View>
  );
}
