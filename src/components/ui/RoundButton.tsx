import { Pressable } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { GLASS_EDGE } from "./glassEdge";
import { Icon, type IconName } from "./Icon";

const LOOKS = {
  glass: { box: "bg-bg/70", color: colors.text },
  plain: { box: "bg-surface-raised", color: colors.text },
  danger: { box: "bg-danger-tonal", color: colors.danger },
};

/**
 * An action whose icon says it all: a pencil edits, a bin deletes. `glass`, a dark disc, is for the corners of a screen that has no
 * navigation header, where it also stands on a photo; `plain` for beside what it acts on, and `danger` for what destroys data.
 */
export function RoundButton({
  icon,
  accessibilityLabel,
  look = "glass",
  disabled = false,
  testID,
  onPress,
}: {
  icon: IconName;
  accessibilityLabel: string;
  look?: keyof typeof LOOKS;
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
}) {
  const { box, color } = LOOKS[look];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, ...(look === "glass" && GLASS_EDGE) }}
      className={`items-center justify-center rounded-full active:opacity-80 ${box}`}
    >
      <Icon name={icon} size={look === "glass" ? 24 : 20} color={disabled ? colors["text-subtle"] : color} />
    </Pressable>
  );
}
