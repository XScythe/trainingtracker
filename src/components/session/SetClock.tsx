import { Text, View } from "react-native";
import { durationText, spokenDuration, wholeMinutes } from "../../domain/duration";
import { useClockWidth } from "./clockWidth";
import { useNow } from "./useNow";

/** How far the clock on the pill grows with the system's text size. */
const LARGEST = 1.1;

/** What says that a set is under way, wherever one shows. */
export function LiveDot() {
  return <View className="h-2 w-2 rounded-full bg-accent" />;
}

/**
 * How long the set to do has been under way. Its own component, so that a second passing draws nothing but itself. `chosen` is for
 * the bright pill that marks the set, in the letters of the name beside it: two fonts do not stand on one line.
 */
export function SetClock({ since, chosen = false }: { since: number; chosen?: boolean }) {
  const passed = Math.max(0, Math.floor((useNow(since) - since) / 1000));
  // Nobody's set takes ten minutes: from there on its seconds tell nothing, and the pill would grow with them.
  const seconds = passed < 600 ? passed : wholeMinutes(passed);
  // The room of a minute from the first second on.
  const minWidth = useClockWidth(60, chosen ? LARGEST : undefined);
  return (
    <View className={chosen ? "bg-chosen" : ""}>
      <Text
        testID="set-clock"
        accessibilityLabel={`Set under way for ${spokenDuration(seconds)}`}
        style={{ fontVariant: ["tabular-nums"], minWidth }}
        {...(chosen && { maxFontSizeMultiplier: LARGEST })}
        className={`text-body ${chosen ? "text-right font-strong text-on-chosen" : "font-display text-text"}`}
      >
        {durationText(seconds)}
      </Text>
    </View>
  );
}
