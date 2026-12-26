import { Text, View } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import { useNow } from "./useNow";

/** What says that a set is under way, wherever one shows. */
export function LiveDot() {
  return <View className="h-2 w-2 rounded-full bg-accent" />;
}

/**
 * How long the set to do has been under way. Its own component, so that a second passing draws nothing but itself. `chosen` is for
 * the bright pill that marks the set, in the letters of the name beside it: two fonts do not stand on one line.
 */
export function SetClock({ since, chosen = false }: { since: number; chosen?: boolean }) {
  const seconds = Math.max(0, Math.floor((useNow(since) - since) / 1000));
  return (
    <View className={chosen ? "bg-chosen" : ""}>
      <Text
        testID="set-clock"
        accessibilityLabel={`Set under way for ${spokenDuration(seconds)}`}
        style={{ fontVariant: ["tabular-nums"] }}
        {...(chosen && { maxFontSizeMultiplier: 1.1 })}
        className={`text-body ${chosen ? "font-strong text-on-chosen" : "font-display text-text"}`}
      >
        {durationText(seconds)}
      </Text>
    </View>
  );
}
