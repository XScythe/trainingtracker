import * as Haptics from "expo-haptics";
import { Pressable, View } from "react-native";
import { CHECK_BOX, CHECK_TARGET, colors } from "../../theme";
import { Icon } from "./Icon";

/** `next` is the set expected now, the screen's one accent action; `open` any other still to log, an empty ring; `logged` one saved. */
const LOOKS = {
  next: { box: "bg-accent", icon: "check", color: colors["on-accent"] },
  open: { box: "", icon: "circle-outline", color: colors["text-muted"] },
  logged: { box: "bg-tonal", icon: "check", color: colors["on-tonal"] },
} as const;

/**
 * The ✓ that logs a set: a light haptic, and a 48 dp press area around its 36 dp box, being pressed mid-set. Once `logged` it is filled and
 * says so: a press takes it back, and a long press is for what can be done with the set.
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
  const look = LOOKS[state];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={onLongPress ? "Takes the set back. Long press for set options" : undefined}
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
      style={{ minHeight: CHECK_TARGET, minWidth: CHECK_TARGET }}
      className="items-center justify-center active:opacity-80"
    >
      <View
        style={{ height: CHECK_BOX, width: CHECK_BOX }}
        className={`items-center justify-center rounded-cell ${look.box} ${disabled ? "opacity-40" : ""}`}
      >
        <Icon name={look.icon} size={state === "open" ? 24 : 20} color={look.color} />
      </View>
    </Pressable>
  );
}
