import { Pressable, Text } from "react-native";
import { TOUCH_TARGET } from "../../theme";

/**
 * A pill for choosing: one of several (`radio`) or a filter (`checkbox`). `name` completes its accessible name;
 * `accessibilityLabel` replaces it, e.g. "Equipment barbell" for the chip "barbell".
 */
export function Chip({
  label,
  name,
  accessibilityLabel,
  role = "radio",
  selected,
  disabled = false,
  onPress,
}: {
  label: string;
  name?: string | undefined;
  accessibilityLabel?: string | undefined;
  role?: "radio" | "checkbox";
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? (name ? `${label} ${name}` : label)}
      accessibilityState={{ checked: selected }}
      // Only when it is: an enabled chip's state is whether it is checked, and Pressable adds `disabled` to it.
      disabled={disabled || undefined}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className={`items-center justify-center rounded-full border px-4 active:opacity-80 ${
        selected ? (disabled ? "border-text-muted bg-text-muted" : "border-text bg-text") : "border-border bg-surface-raised"
      }`}
    >
      <Text className={`font-strong text-body ${selected ? "text-bg" : disabled ? "text-text-muted" : "text-text"}`}>{label}</Text>
    </Pressable>
  );
}
