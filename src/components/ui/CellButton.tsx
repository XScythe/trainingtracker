import { Pressable, Text, View } from "react-native";
import { ROW_HEIGHT, TOUCH_TARGET } from "../../theme";

/**
 * A cell of a set table: a short text or number on one line. With `onPress` or `onLongPress` it is a button with a 48 dp
 * press area; without them it only shows. `accessibilityLabel` says what the column around it says on screen.
 */
export function CellButton({
  text,
  accessibilityLabel,
  muted = false,
  testID,
  onPress,
  onLongPress,
}: {
  text: string;
  accessibilityLabel: string;
  muted?: boolean;
  testID?: string;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
}) {
  const content = (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      style={{ fontVariant: ["tabular-nums"] }}
      className={`text-center font-display text-row ${muted ? "text-text-muted" : "text-text"}`}
    >
      {text}
    </Text>
  );
  const slop = (TOUCH_TARGET - ROW_HEIGHT) / 2;
  if (!onPress && !onLongPress) {
    return (
      <View testID={testID} accessible accessibilityLabel={accessibilityLabel} style={{ minHeight: ROW_HEIGHT }} className="justify-center">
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
      hitSlop={{ top: slop, bottom: slop, left: slop, right: slop }}
      style={{ minHeight: ROW_HEIGHT }}
      className="justify-center rounded-card active:opacity-80"
    >
      {content}
    </Pressable>
  );
}
