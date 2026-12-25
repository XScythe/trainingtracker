import { Text, View } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import { useNow } from "./useNow";

/** What says that a set is under way, wherever one shows. */
export function LiveDot() {
  return <View className="h-2 w-2 rounded-full bg-accent" />;
}

/** How long the set to do has been under way. Its own component, so that a second passing draws nothing but itself. */
export function SetClock({ since }: { since: number }) {
  const seconds = Math.max(0, Math.floor((useNow(since) - since) / 1000));
  return (
    <Text
      testID="set-clock"
      accessibilityLabel={`Set under way for ${spokenDuration(seconds)}`}
      style={{ fontVariant: ["tabular-nums"] }}
      className="font-display text-body text-text"
    >
      {durationText(seconds)}
    </Text>
  );
}
