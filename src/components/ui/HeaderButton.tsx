import { Pressable, Text } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

/**
 * An action in the navigation header that opens another part of the app: its label, or with `icon` that icon alone,
 * the label then being its accessible name. `quiet` draws the icon small and muted, for a place gone to now and then beside the title.
 */
export function HeaderButton({
  label,
  icon,
  quiet = false,
  onPress,
}: {
  label: string;
  icon?: IconName;
  quiet?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className="items-center justify-center rounded-full px-2 active:opacity-80"
    >
      {icon ? (
        <Icon name={icon} size={quiet ? 22 : 24} color={colors[quiet ? "text-muted" : "text"]} />
      ) : (
        <Text className="font-strong text-body text-text">{label}</Text>
      )}
    </Pressable>
  );
}
