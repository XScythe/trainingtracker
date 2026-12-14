import * as Haptics from "expo-haptics";
import { Pressable, View } from "react-native";
import { colors, LARGE_TOUCH_TARGET, ROW_HEIGHT } from "../../theme";
import { Icon } from "./Icon";

/** `next` is the set expected now, the screen's one accent action; `open` any other still to log; `logged` one saved. */
const LOOKS = {
  next: { box: "bg-accent", icon: colors["on-accent"] },
  open: { box: "border border-text-muted", icon: colors["text-muted"] },
  logged: { box: "bg-text-muted", icon: colors.bg },
};
const DISABLED = { box: "border border-border", icon: colors["text-subtle"] };

/**
 * The ✓ that logs a set: a light haptic, and a 52 dp press area, being pressed mid-set. Once `logged` it is filled and
 * only says so: it takes a long press, for what can be done with the set.
 */
export function CheckButton({
  state,
  accessibilityLabel,
  disabled = false,
  testID,
  onPress,
  onLongPress,
}: {
  state: keyof typeof LOOKS;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const look = disabled ? DISABLED : LOOKS[state];
  const slop = (LARGE_TOUCH_TARGET - ROW_HEIGHT) / 2;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={onLongPress ? "Long press for set options" : undefined}
      accessibilityState={{ disabled, checked: state === "logged" }}
      disabled={disabled}
      onPress={
        onPress &&
        (() => {
          // Best effort: a phone without a vibrator still logs.
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          onPress();
        })
      }
      onLongPress={onLongPress}
      hitSlop={slop}
      style={{ minHeight: ROW_HEIGHT, minWidth: ROW_HEIGHT }}
      className={`items-center justify-center rounded-card active:opacity-80 ${look.box}`}
    >
      <View>
        <Icon name="check" color={look.icon} />
      </View>
    </Pressable>
  );
}
