import { Text, View } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import { isResting, restOverSeconds, restProgress, restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { Button } from "../ui/Button";
import { useKeyboardHeight } from "../useKeyboardHeight";
import type { IconName } from "../ui/Icon";
import { ProgressBar } from "../ui/ProgressBar";
import { RoundButton } from "../ui/RoundButton";
import { requestExactAlarmAccess } from "../../notifications/session-notification";
import { REST_REASON_TEXT } from "./restReason";
import { useAlertMayBeLate } from "./useAlertMayBeLate";
import { useNow } from "./useNow";

/** A control of fixed width beside the countdown. */
function RestControl({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <View className="w-14 items-center">
      <RoundButton look="plain" icon={icon} accessibilityLabel={label} onPress={onPress} />
    </View>
  );
}

/**
 * The Rest Timer in the Session's footer: how far the rest is and what comes after it, then one slim row of the countdown and
 * what holds or skips it. Held, it stands still and dimmed. Once the rest is over the row turns to the green of a set and counts the
 * time since. The row never wraps, so the controls stay in thumb reach on a narrow screen and at a large text size. While its alert may
 * be late, a running rest says so above the row, so that the controls stay where they are, and offers the system setting that fixes it.
 * No rest shows nothing.
 */
export function RestBar({
  rest,
  next,
  onPause,
  onSkip,
}: {
  /** The rest running, or over; null for none. */
  rest: Rest | null;
  /** The set to do after the rest, e.g. "Bench Press · 60 kg × 8"; null when none is left. */
  next: string | null;
  /** Holds the rest, or lets it run on. */
  onPause: () => void;
  onSkip: () => void;
}) {
  const now = useNow(rest === null || rest.pausedAt !== undefined ? null : rest.endsAt);
  // The keyboard leaves room for a row or two of the table: what only informs gives way to them.
  const typing = useKeyboardHeight() > 0;
  const alertMayBeLate = useAlertMayBeLate();
  const timer = restTimerAt(rest, now);
  if (timer.status === "idle") return null;
  const resting = isResting(timer);
  const paused = timer.status === "paused";
  const seconds = resting ? restRemainingSeconds(timer, now) : restOverSeconds(timer, now);
  const captions = [paused ? "Paused" : timer.reason && REST_REASON_TEXT[timer.reason], next && `Next: ${next}`].filter(Boolean);
  return (
    // The grounds of the player, so that a rest is never taken for a set.
    <View className={`gap-2 rounded-control p-2 ${resting ? "bg-rest" : "bg-set"}`}>
      {timer.status === "running" && alertMayBeLate && (
        <View className="gap-2">
          <Text className="font-body text-caption text-warning">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <Button label="Allow exact alarms" onPress={requestExactAlarmAccess} />
        </View>
      )}
      {resting && (
        <View className={paused ? "opacity-50" : ""}>
          <ProgressBar tone="info" value={restProgress(timer, now)} />
        </View>
      )}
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
          One size alone: Android gives a line the line height of a smaller text nested in it, which cuts off the digits. The
          name says what the countdown is of.
        */}
        <Text
          testID="rest-timer"
          accessibilityLabel={`Rest ${resting ? "" : "over for "}${spokenDuration(seconds)}${paused ? ", paused" : ""}`}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={{ fontVariant: ["tabular-nums"] }}
          className={`flex-1 font-display ${resting ? "text-timer" : "text-heading"} text-text`}
        >
          {resting ? durationText(seconds) : `Rest over +${durationText(seconds)}`}
        </Text>
        {resting && <RestControl icon={paused ? "play" : "pause"} label={paused ? "Continue rest" : "Pause rest"} onPress={onPause} />}
        <RestControl icon={resting ? "skip-next" : "close"} label={resting ? "Skip rest" : "Close the Rest Timer"} onPress={onSkip} />
      </View>
    </View>
  );
}
