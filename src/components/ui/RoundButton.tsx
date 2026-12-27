import { Pressable, Text, View } from "react-native";
import { colors, LARGE_TOUCH_TARGET, TOUCH_TARGET } from "../../theme";
import { GLASS_EDGE } from "./glassEdge";
import { Icon, type IconName } from "./Icon";

const LOOKS = {
  glass: { box: "bg-bg/70", color: colors.text },
  plain: { box: "bg-surface-raised", color: colors.text },
  chosen: { box: "bg-chosen", color: colors["on-chosen"] },
  danger: { box: "bg-danger-tonal", color: colors.danger },
};

/**
 * An action whose icon says it all: a pencil edits, a bin deletes. `glass`, a dark disc, is for the corners of a screen that has no
 * navigation header, where it also stands on a photo; `plain` for beside what it acts on, `chosen` for one that
 * has taken what it is beside, and `danger` for what destroys data. `count` stands on its corner, for how much of something is on.
 * `size="large"` is for the player's controls, pressed mid-set without looking closely.
 */
export function RoundButton({
  icon,
  accessibilityLabel,
  accessibilityHint,
  look = "glass",
  count = 0,
  size = "regular",
  disabled = false,
  testID,
  onPress,
}: {
  icon: IconName;
  accessibilityLabel: string;
  accessibilityHint?: string;
  look?: keyof typeof LOOKS;
  count?: number;
  size?: "regular" | "large";
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
}) {
  const { box, color } = LOOKS[look];
  const side = size === "large" ? LARGE_TOUCH_TARGET : TOUCH_TARGET;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: side, minWidth: side, ...(look === "glass" && GLASS_EDGE) }}
      className={`items-center justify-center rounded-full active:opacity-80 ${box}`}
    >
      <Icon name={icon} size={size === "large" ? 28 : look === "glass" ? 24 : 20} color={disabled ? colors["text-subtle"] : color} />
      {count > 0 && (
        <View className="absolute -right-1 -top-1 h-5 min-w-5 items-center justify-center rounded-full bg-chosen px-1">
          <Text maxFontSizeMultiplier={1} className="font-strong text-caption text-on-chosen">
            {count}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
