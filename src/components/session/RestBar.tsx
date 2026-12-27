import { Text, useWindowDimensions, View } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import { isResting, restOverSeconds, restProgress, restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { useKeyboardHeight } from "../useKeyboardHeight";
import type { IconName } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { ProgressBar } from "../ui/ProgressBar";
import { RoundButton } from "../ui/RoundButton";
import { LateAlert } from "./LateAlert";
import { REST_REASON_TEXT } from "./restReason";
import { useNow } from "./useNow";

/** The height of the countdown, in dp at the usual text size, kept once the rest is over, and how far it grows with the text size. */
const COUNTDOWN_LINE = 44;
const LARGEST_COUNTDOWN = 1.2;

/** A control of fixed width beside the countdown. */
function RestControl({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <View className="w-14 items-center">
      <RoundButton look="plain" icon={icon} accessibilityLabel={label} onPress={onPress} />
    </View>
  );
}

/**
 * The Rest Timer in the Session's footer: how far the rest is, then one slim row of the countdown and
 * what holds or skips it. Held, it stands still and dimmed. Once the rest is over the row turns to the green of a set and counts the
 * time since. The row never wraps, so the controls stay in thumb reach on a narrow screen and at a large text size. While its alert may
 * be late, it says so above the row, so that the controls stay where they are.
 * No rest shows nothing.
 */
export function RestBar({
  rest,
  onPause,
  onSkip,
  onOpen,
}: {
  /** The rest running, or over; null for none. */
  rest: Rest | null;
  /** Holds the rest, or lets it run on. */
  onPause: () => void;
  onSkip: () => void;
  /** Goes to the rest's own screen, where there is one. */
  onOpen?: (() => void) | undefined;
}) {
  const now = useNow(rest === null || rest.pausedAt !== undefined ? null : rest.endsAt);
  const { fontScale } = useWindowDimensions();
  // The keyboard leaves room for a row or two of the table: what only informs gives way to them.
  const typing = useKeyboardHeight() > 0;
  const timer = restTimerAt(rest, now);
  if (timer.status === "idle") return null;
  const resting = isResting(timer);
  const paused = timer.status === "paused";
  const seconds = resting ? restRemainingSeconds(timer, now) : restOverSeconds(timer, now);
  const caption = paused ? "Paused" : timer.reason && REST_REASON_TEXT[timer.reason];
  return (
    // The grounds of the player, so that a rest is never taken for a set.
    <View className={`gap-2 rounded-control p-2 ${resting ? "bg-rest" : "bg-set"}`}>
      {!typing && <LateAlert />}
      {/* It and the line below keep their place once the rest is over, so that the table above does not move by itself. */}
      <View className={paused ? "opacity-50" : resting ? "" : "opacity-0"}>
        <ProgressBar tone="info" value={resting ? restProgress(timer, now) : 0} />
      </View>
      {!typing && (
        <Text testID={caption ? "rest-caption" : undefined} numberOfLines={1} className="font-body text-caption text-text-muted">
          {caption ?? " "}
        </Text>
      )}
      <View
        testID="rest-timer-controls"
        style={{ minHeight: COUNTDOWN_LINE * Math.min(fontScale, LARGEST_COUNTDOWN) }}
        className="flex-row items-center gap-2"
      >
        {/*
          One size alone: Android gives a line the line height of a smaller text nested in it, which cuts off the digits. The
          name says what the countdown is of.
        */}
        <PressArea
          testID="rest-timer"
          accessibilityLabel={`Rest ${resting ? "" : "over for "}${spokenDuration(seconds)}${paused ? ", paused" : ""}`}
          onPress={onOpen}
          className="flex-1 justify-center"
        >
          <Text
            testID="rest-countdown"
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={LARGEST_COUNTDOWN}
            style={{ fontVariant: ["tabular-nums"] }}
            className={`font-display ${resting ? "text-timer" : "text-heading"} text-text`}
          >
            {resting ? durationText(seconds) : `Rest over +${durationText(seconds)}`}
          </Text>
        </PressArea>
        {resting && (
          <RestControl icon={paused ? "timer-play-outline" : "pause"} label={paused ? "Continue rest" : "Pause rest"} onPress={onPause} />
        )}
        {/* ▶ as in the player: ⏭ is there for the next Exercise. */}
        <RestControl icon={resting ? "play" : "close"} label={resting ? "Skip rest" : "Close the Rest Timer"} onPress={onSkip} />
      </View>
    </View>
  );
}
