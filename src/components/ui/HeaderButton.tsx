import { Pressable, Text } from "react-native";
import { TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

/**
 * An action in the navigation header that opens another part of the app: its label, or with `icon` that icon alone,
 * the label then being its accessible name.
 */
export function HeaderButton({ label, icon, onPress }: { label: string; icon?: IconName; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className="items-center justify-center rounded-full px-2 active:opacity-80"
    >
      {icon ? <Icon name={icon} /> : <Text className="font-strong text-body text-text">{label}</Text>}
    </Pressable>
  );
}
