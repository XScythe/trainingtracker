import { Pressable, Text, View } from "react-native";
import { TOUCH_TARGET } from "../../theme";

/**
 * A cell of a set table: a short text or number on one line. With `onPress` or `onLongPress` it is a button, 48 dp high
 * and as wide as its column; without them it only shows. `accessibilityLabel` says what the column around it says on screen, and
 * what `detail`, a second, smaller line, does; `progress` paints that line `accent`.
 */
export function CellButton({
  text,
  accessibilityLabel,
  muted = false,
  detail,
  progress = false,
  testID,
  onPress,
  onLongPress,
}: {
  text: string;
  accessibilityLabel: string;
  muted?: boolean;
  detail?: string | undefined;
  progress?: boolean;
  testID?: string;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
}) {
  const content = (
    <>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ fontVariant: ["tabular-nums"] }}
        className={`text-center font-display text-row ${muted ? "text-text-muted" : "text-text"}`}
      >
        {text}
      </Text>
      {detail !== undefined && (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.3}
          className={`text-center font-body text-caption ${progress ? "text-accent" : "text-text-muted"}`}
        >
          {detail}
        </Text>
      )}
    </>
  );
  if (!onPress && !onLongPress) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={accessibilityLabel}
        style={{ minHeight: TOUCH_TARGET }}
        className="justify-center"
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onLongPress={onLongPress}
      style={{ minHeight: TOUCH_TARGET }}
      className="justify-center rounded-cell active:opacity-80"
    >
      {content}
    </Pressable>
  );
}
