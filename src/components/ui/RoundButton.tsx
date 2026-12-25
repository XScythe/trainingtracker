import { Pressable } from "react-native";
import { TOUCH_TARGET } from "../../theme";
import { GLASS_EDGE } from "./glassEdge";
import { Icon, type IconName } from "./Icon";

/** An icon alone on a dark disc, for the corners of a screen that has no navigation header, where it also stands on a photo. */
export function RoundButton({
  icon,
  accessibilityLabel,
  testID,
  onPress,
}: {
  icon: IconName;
  accessibilityLabel: string;
  testID?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, ...GLASS_EDGE }}
      className="items-center justify-center rounded-full bg-bg/70 active:opacity-80"
    >
      <Icon name={icon} />
    </Pressable>
  );
}
