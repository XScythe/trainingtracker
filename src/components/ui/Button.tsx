import * as Haptics from "expo-haptics";
import { Pressable, Text, type GestureResponderEvent } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

const LOOKS = {
  primary: { box: "bg-accent", label: "text-on-accent", color: colors["on-accent"] },
  secondary: { box: "border border-border bg-surface-raised", label: "text-text", color: colors.text },
  danger: { box: "border border-danger", label: "text-danger", color: colors.danger },
};
const DISABLED = { box: "bg-surface-raised", label: "text-text-subtle", color: colors["text-subtle"] };

type Press = (event: GestureResponderEvent) => void;

/**
 * An action. `primary` is a screen's one accent action and gives a light haptic impact; `danger` destroys data.
 * `name` completes the accessible name with what it acts on, e.g. "Discard Upper A". `role="link"` is for navigation,
 * where a `Link asChild` around the button gives it its press.
 */
export function Button({
  label,
  name,
  variant = "secondary",
  icon,
  disabled = false,
  role = "button",
  onPress,
}: {
  label: string;
  name?: string;
  variant?: keyof typeof LOOKS;
  icon?: IconName;
  disabled?: boolean;
} & ({ role?: "button"; onPress: Press } | { role: "link"; onPress?: Press })) {
  const look = disabled ? DISABLED : LOOKS[variant];
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={name ? `${label} ${name}` : label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={(event) => {
        // Best effort: a phone without a vibrator still acts.
        if (variant === "primary") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress?.(event);
      }}
      style={{ minHeight: TOUCH_TARGET }}
      className={`flex-row items-center justify-center gap-2 rounded-full px-5 py-2 active:opacity-80 ${look.box}`}
    >
      {icon && <Icon name={icon} size={20} color={look.color} />}
      <Text className={`font-display text-heading ${look.label}`}>{label}</Text>
    </Pressable>
  );
}
