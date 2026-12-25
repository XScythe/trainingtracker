import { Text, View } from "react-native";
import type { RestReason } from "../../domain/adaptive-rest";
import {
  REST_ADJUSTMENT_SECONDS,
  restOverSeconds,
  restProgress,
  restRemainingSeconds,
  settleRest,
  type RestTimer,
} from "../../domain/rest-timer";
import { restText } from "../SetPrescriptionForm";
import { Button } from "../ui/Button";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { ProgressBar } from "../ui/ProgressBar";
import { useNow } from "./useNow";

/** Why the rest is not the prescribed one. */
const REST_REASON_TEXT: Record<RestReason, string> = {
  "warm-up": "Shorter rest: warm-up",
  "to-failure": "Longer rest: set to failure",
  "below-range": "Longer rest: below the rep range",
  "fewer-than-last-time": "Longer rest: fewer reps than last time",
  "fewer-than-set-before": "Longer rest: reps dropped since the last set",
};

/** A control of fixed width beside the countdown, `accessibilityLabel` saying what its short label means. */
function RestControl({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) {
  return (
    <View className="w-14">
      <Button size="large" label={label} accessibilityLabel={accessibilityLabel} onPress={onPress} />
    </View>
  );
}

/**
 * The Rest Timer in the Session's footer: how far the rest is and what comes after it, then one slim row of the countdown and
 * what adds or subtracts 15 seconds or skips it. Once the rest is over the row counts the time since. The row never wraps, so the
 * controls stay in thumb reach on a narrow screen and at a large text size. While `alertMayBeLate`, a running rest says so above the
 * row, so that the controls stay where they are, and offers the system setting that fixes it. An idle timer shows nothing.
 */
export function RestBar({
  timer: latest,
  next,
  alertMayBeLate,
  onAllowExactAlarms,
  onAdjust,
  onSkip,
}: {
  timer: RestTimer;
  /** The set to do after the rest, e.g. "Bench Press · 60 kg × 8"; null when none is left. */
  next: string | null;
  alertMayBeLate: boolean;
  onAllowExactAlarms: () => void;
  onAdjust: (seconds: number) => void;
  onSkip: () => void;
}) {
  const now = useNow(latest.status === "idle" ? null : latest.endsAt);
  // The keyboard leaves room for a row or two of the table: what only informs gives way to them.
  const typing = useKeyboardHeight() > 0;
  const timer = settleRest(latest, now);
  if (timer.status === "idle") return null;
  const running = timer.status === "running";
  const time = restText(restRemainingSeconds(timer, now));
  const over = restText(restOverSeconds(timer, now));
  const captions = [timer.reason && REST_REASON_TEXT[timer.reason], next && `Next: ${next}`].filter(Boolean);
  return (
    <>
      {running && alertMayBeLate && (
        <View className="gap-2">
          <Text className="font-body text-caption text-warning">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <Button label="Allow exact alarms" onPress={onAllowExactAlarms} />
        </View>
      )}
      <ProgressBar value={restProgress(timer, now)} />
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
          accessibilityLabel={running ? `Rest ${time}` : `Rest over for ${over}`}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={{ fontVariant: ["tabular-nums"] }}
          className={`flex-1 font-display ${running ? "text-timer text-text" : "text-heading text-accent"}`}
        >
          {running ? time : `Rest over +${over}`}
        </Text>
        {running && (
          <>
            <RestControl label="−15" accessibilityLabel="Subtract 15 seconds" onPress={() => onAdjust(-REST_ADJUSTMENT_SECONDS)} />
            <RestControl label="+15" accessibilityLabel="Add 15 seconds" onPress={() => onAdjust(REST_ADJUSTMENT_SECONDS)} />
          </>
        )}
        <RestControl
          label={running ? "Skip" : "Close"}
          accessibilityLabel={running ? "Skip rest" : "Close the Rest Timer"}
          onPress={onSkip}
        />
      </View>
    </>
  );
}
