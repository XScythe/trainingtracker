import { Text, View } from "react-native";
import { REST_ADJUSTMENT_SECONDS, restRemainingSeconds, type RestTimer } from "../../domain/rest-timer";
import { restText } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";

/** A control of fixed width beside the countdown, `accessibilityLabel` saying what its short label means. */
function RestControl({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) {
  return (
    <View className="w-14">
      <Button size="large" label={label} accessibilityLabel={accessibilityLabel} onPress={onPress} />
    </View>
  );
}

/**
 * The Rest Timer in the Session's footer, one slim row: the countdown, then add or subtract 15 seconds from a running rest,
 * or skip it. The row never wraps, so the controls stay in thumb reach on a narrow screen and at a large text size. While
 * `alertMayBeLate`, a running rest says so above the row, so that the controls stay where they are, and offers the system
 * setting that fixes it. An idle timer shows nothing.
 */
export function RestBar({
  timer,
  now,
  alertMayBeLate,
  onAllowExactAlarms,
  onAdjust,
  onSkip,
}: {
  timer: RestTimer;
  now: number;
  alertMayBeLate: boolean;
  onAllowExactAlarms: () => void;
  onAdjust: (seconds: number) => void;
  onSkip: () => void;
}) {
  if (timer.status === "idle") return null;
  const running = timer.status === "running";
  const time = running ? restText(restRemainingSeconds(timer, now)) : "";
  return (
    <>
      {running && alertMayBeLate && (
        <View className="gap-2">
          <Text className="font-body text-caption text-warning">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <Button label="Allow exact alarms" onPress={onAllowExactAlarms} />
        </View>
      )}
      <View testID="rest-timer-controls" className="flex-row items-center gap-2">
        {/*
          One size alone: Android gives a line the line height of a smaller text nested in it, which cuts off the digits. Beside
          three controls at 320 dp there is room for no word before them, and under one for none above: the name says it.
        */}
        <Text
          testID="rest-timer"
          accessibilityLabel={running ? `Rest ${time}` : undefined}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={{ fontVariant: ["tabular-nums"] }}
          className={`flex-1 font-display text-text ${running ? "text-timer" : "text-heading"}`}
        >
          {running ? time : "Rest over"}
        </Text>
        {running && (
          <>
            <RestControl label="−15" accessibilityLabel="Subtract 15 seconds" onPress={() => onAdjust(-REST_ADJUSTMENT_SECONDS)} />
            <RestControl label="+15" accessibilityLabel="Add 15 seconds" onPress={() => onAdjust(REST_ADJUSTMENT_SECONDS)} />
          </>
        )}
        <RestControl label="Skip" accessibilityLabel="Skip rest" onPress={onSkip} />
      </View>
    </>
  );
}
