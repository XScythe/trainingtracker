import { Pressable, Text, View } from "react-native";
import { colors, LARGE_TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

/**
 * One of a few answers to a question a screen or sheet asks, each on a row of its own: an icon where one is honest, the answer and what
 * it means. The chosen one is filled like a chosen Chip and ticked. `label` alone is its accessible name.
 */
export function ChoiceRow({
  label,
  detail,
  icon,
  selected,
  onPress,
}: {
  label: string;
  detail?: string;
  icon?: IconName;
  selected: boolean;
  onPress: () => void;
}) {
  const color = colors[selected ? "on-chosen" : "text"];
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{ minHeight: LARGE_TOUCH_TARGET }}
      className={`flex-row items-center gap-3 rounded-control px-4 py-2 active:opacity-80 ${selected ? "bg-chosen" : "bg-surface-raised"}`}
    >
      {icon && <Icon name={icon} color={color} />}
      <View className="flex-1">
        <Text className={`font-strong text-body ${selected ? "text-on-chosen" : "text-text"}`}>{label}</Text>
        {detail && <Text className={`font-body text-caption ${selected ? "text-on-chosen" : "text-text-muted"}`}>{detail}</Text>}
      </View>
      {/* Its room is kept, so that the text does not wrap anew. */}
      <View className={selected ? "" : "opacity-0"}>
        <Icon name="check-circle" color={color} />
      </View>
    </Pressable>
  );
}
