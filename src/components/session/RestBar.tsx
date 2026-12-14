import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { REST_ADJUSTMENT_SECONDS, restRemainingSeconds, type RestTimer } from "../../domain/rest-timer";
import { restText } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";

/**
 * The Rest Timer's large countdown. While `alertMayBeLate`, a running rest says so, above the countdown so that the
 * controls stay where they are, and offers the system setting that fixes it.
 */
function RestCountdown({
  timer,
  now,
  alertMayBeLate,
  onAllowExactAlarms,
}: {
  timer: RestTimer;
  now: number;
  alertMayBeLate: boolean;
  onAllowExactAlarms: () => void;
}) {
  return (
    <View className="gap-2">
      {timer.status === "running" && alertMayBeLate && (
        <View className="gap-2">
          <Text className="font-body text-caption text-warning">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <Button label="Allow exact alarms" onPress={onAllowExactAlarms} />
        </View>
      )}
      <Text
        testID="rest-timer"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.2}
        style={{ fontVariant: ["tabular-nums"] }}
        className="text-center font-display text-display text-text"
      >
        {timer.status === "running" ? `Rest ${restText(restRemainingSeconds(timer, now))}` : "Rest over"}
      </Text>
    </View>
  );
}

/**
 * Add or subtract 15 seconds from a running rest, or skip it. Always one row of equal shares, never wrapping, so the
 * controls stay in thumb reach on a narrow screen and at a large text size.
 */
function RestControls({ running, onAdjust, onSkip }: { running: boolean; onAdjust: (seconds: number) => void; onSkip: () => void }) {
  return (
    <View testID="rest-timer-controls" className="flex-row gap-2">
      {running && (
        <>
          <View className="flex-1">
            <Button
              size="large"
              label="−15 s"
              accessibilityLabel="Subtract 15 seconds"
              onPress={() => onAdjust(-REST_ADJUSTMENT_SECONDS)}
            />
          </View>
          <View className="flex-1">
            <Button size="large" label="+15 s" accessibilityLabel="Add 15 seconds" onPress={() => onAdjust(REST_ADJUSTMENT_SECONDS)} />
          </View>
        </>
      )}
      <View className="flex-1">
        <Button size="large" label="Skip rest" onPress={onSkip} />
      </View>
    </View>
  );
}

/**
 * The Rest Timer in the Session's footer: the countdown, then `children`, then the controls. An idle timer shows the
 * children alone. They go between because below the controls they would push those out of the bottom third of a short
 * screen.
 */
export function RestBar({
  timer,
  now,
  alertMayBeLate,
  onAllowExactAlarms,
  onAdjust,
  onSkip,
  children,
}: {
  timer: RestTimer;
  now: number;
  alertMayBeLate: boolean;
  onAllowExactAlarms: () => void;
  onAdjust: (seconds: number) => void;
  onSkip: () => void;
  children?: ReactNode;
}) {
  const resting = timer.status !== "idle";
  return (
    <>
      {resting && <RestCountdown timer={timer} now={now} alertMayBeLate={alertMayBeLate} onAllowExactAlarms={onAllowExactAlarms} />}
      {children}
      {resting && <RestControls running={timer.status === "running"} onAdjust={onAdjust} onSkip={onSkip} />}
    </>
  );
}
