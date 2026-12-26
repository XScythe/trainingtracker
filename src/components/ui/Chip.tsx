import { Pressable, Text } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";

/**
 * A pill for choosing: one of several (`radio`) or any number of them (`checkbox`: + where it is off and ✓ where it is on, in one place, so that a row does not wrap anew). `name` completes its accessible name;
 * `accessibilityLabel` replaces it, e.g. "Equipment barbell" for the chip "barbell". `round` is for a label of one letter, such as a weekday's:
 * a circle whose fill alone says it is on, so that a row of them never shifts.
 */
export function Chip({
  label,
  name,
  accessibilityLabel,
  role = "radio",
  selected,
  disabled = false,
  round = false,
  onPress,
}: {
  label: string;
  name?: string | undefined;
  accessibilityLabel?: string | undefined;
  role?: "radio" | "checkbox";
  selected: boolean;
  disabled?: boolean;
  round?: boolean;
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
      className={`flex-row items-center justify-center gap-1 rounded-full ${round ? "" : "px-4"} active:opacity-80 ${selected ? "bg-chosen" : "bg-surface-raised"}`}
    >
      {role === "checkbox" && !round && (
        <Icon name={selected ? "check" : "plus"} size={18} color={colors[selected ? "on-chosen" : "text-muted"]} />
      )}
      <Text className={`font-strong text-body ${selected ? "text-on-chosen" : disabled ? "text-text-muted" : "text-text"}`}>{label}</Text>
    </Pressable>
  );
}
