import { Text, View } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import {
  REST_ADJUSTMENT_SECONDS,
  restOverSeconds,
  restProgress,
  restRemainingSeconds,
  restTimerAt,
  type Rest,
} from "../../domain/rest-timer";
import { Button } from "../ui/Button";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { ProgressBar } from "../ui/ProgressBar";
import { requestExactAlarmAccess } from "../../notifications/session-notification";
import { REST_REASON_TEXT } from "./restReason";
import { useAlertMayBeLate } from "./useAlertMayBeLate";
import { useNow } from "./useNow";

/** A control of fixed width beside the countdown, `accessibilityLabel` saying what its short label means. */
function RestControl({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) {
  return (
    <View className="w-14">
      <Button size="compact" label={label} accessibilityLabel={accessibilityLabel} onPress={onPress} />
    </View>
  );
}

/**
 * The Rest Timer in the Session's footer: how far the rest is and what comes after it, then one slim row of the countdown and
 * what adds or subtracts 15 seconds or skips it. Once the rest is over the row counts the time since. The row never wraps, so the
 * controls stay in thumb reach on a narrow screen and at a large text size. While its alert may be late, a running rest says so above the
 * row, so that the controls stay where they are, and offers the system setting that fixes it. No rest shows nothing.
 */
export function RestBar({
  rest,
  next,
  onAdjust,
  onSkip,
}: {
  /** The rest running, or over; null for none. */
  rest: Rest | null;
  /** The set to do after the rest, e.g. "Bench Press · 60 kg × 8"; null when none is left. */
  next: string | null;
  onAdjust: (seconds: number) => void;
  onSkip: () => void;
}) {
  const now = useNow(rest && rest.endsAt);
  // The keyboard leaves room for a row or two of the table: what only informs gives way to them.
  const typing = useKeyboardHeight() > 0;
  const alertMayBeLate = useAlertMayBeLate();
  const timer = restTimerAt(rest, now);
  if (timer.status === "idle") return null;
  const running = timer.status === "running";
  const seconds = running ? restRemainingSeconds(timer, now) : restOverSeconds(timer, now);
  const captions = [timer.reason && REST_REASON_TEXT[timer.reason], next && `Next: ${next}`].filter(Boolean);
  return (
    // Its own ground, so that a rest is never taken for a set.
    <View className={`gap-2 ${running ? "rounded-control bg-rest p-2" : ""}`}>
      {running && alertMayBeLate && (
        <View className="gap-2">
          <Text className="font-body text-caption text-warning">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <Button label="Allow exact alarms" onPress={requestExactAlarmAccess} />
        </View>
      )}
      <ProgressBar tone="info" value={restProgress(timer, now)} />
      {!typing && captions.length > 0 && (
        <View>
          {captions.map((caption) => (
            <Text key={caption} testID="rest-caption" numberOfLines={1} className="font-body text-caption text-text-muted">
              {caption}
            </Text>
          ))}
        </View>
      )}
      <View testID="rest-timer-controls" className="flex-row items-center gap-2">
        {/*
          One size alone: Android gives a line the line height of a smaller text nested in it, which cuts off the digits. Beside
          three controls at 320 dp there is room for no word before them, and under one for none above: the name says it.
        */}
        <Text
          testID="rest-timer"
          accessibilityLabel={`Rest ${running ? "" : "over for "}${spokenDuration(seconds)}`}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={{ fontVariant: ["tabular-nums"] }}
          className={`flex-1 font-display ${running ? "text-timer text-text" : "text-heading text-text"}`}
        >
          {running ? durationText(seconds) : `Rest over +${durationText(seconds)}`}
        </Text>
        {running && (
          <>
            <RestControl label="−15s" accessibilityLabel="Subtract 15 seconds" onPress={() => onAdjust(-REST_ADJUSTMENT_SECONDS)} />
            <RestControl label="+15s" accessibilityLabel="Add 15 seconds" onPress={() => onAdjust(REST_ADJUSTMENT_SECONDS)} />
          </>
        )}
        <RestControl
          label={running ? "Skip" : "Close"}
          accessibilityLabel={running ? "Skip rest" : "Close the Rest Timer"}
          onPress={onSkip}
        />
      </View>
    </View>
  );
}
