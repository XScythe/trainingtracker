import * as Haptics from "expo-haptics";
import { Pressable, Text } from "react-native";
import { colors, LARGE_TOUCH_TARGET, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

const LOOKS = {
  primary: { box: "bg-accent", label: "text-on-accent", color: colors["on-accent"] },
  secondary: { box: "border border-border bg-surface-raised", label: "text-text", color: colors.text },
  danger: { box: "border border-danger", label: "text-danger", color: colors.danger },
};
const DISABLED = { box: "bg-surface-raised", label: "text-text-subtle", color: colors["text-subtle"] };
/** How far the system's text size grows a large button's label: further, and the button grows past its 56 dp. */
const LARGE_LABEL_MAX_SCALE = 1.6;

/**
 * An action. `primary` is a screen's one accent action and gives a light haptic impact, as `haptic` does on another
 * button that logs sets; `danger` destroys data.
 * `name` completes the accessible name with what it acts on, e.g. "Discard Upper A";
 * `accessibilityLabel` replaces it, e.g. "Add 15 seconds" for "+15 s". `size="large"` is for what is pressed mid-set:
 * its label stays on one line, shrinking to fit, so the button is 56 dp at any width and text size.
 */
export function Button({
  label,
  name,
  accessibilityLabel,
  variant = "secondary",
  size = "regular",
  icon,
  haptic = variant === "primary",
  disabled = false,
  onPress,
}: {
  label: string;
  name?: string;
  accessibilityLabel?: string;
  variant?: keyof typeof LOOKS;
  size?: "regular" | "large";
  icon?: IconName;
  haptic?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const look = disabled ? DISABLED : LOOKS[variant];
  const large = size === "large";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (name ? `${label} ${name}` : label)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        // Best effort: a phone without a vibrator still acts.
        if (haptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={{ minHeight: large ? LARGE_TOUCH_TARGET : TOUCH_TARGET }}
      className={`flex-row items-center justify-center gap-2 rounded-full py-2 active:opacity-80 ${large ? "px-2" : "px-5"} ${look.box}`}
    >
      {icon && <Icon name={icon} size={20} color={look.color} />}
      <Text
        numberOfLines={large ? 1 : undefined}
        adjustsFontSizeToFit={large || undefined}
        maxFontSizeMultiplier={large ? LARGE_LABEL_MAX_SCALE : undefined}
        className={`font-display text-heading ${large ? "shrink" : ""} ${look.label}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
