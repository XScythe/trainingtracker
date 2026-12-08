import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { ComponentProps } from "react";
import { View } from "react-native";
import { colors } from "../../theme";

export type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];

/** The app's one icon set. Decorative: the label beside it carries the meaning, so screen readers skip it. */
export function Icon({ name, size = 24, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <MaterialCommunityIcons name={name} size={size} color={color} />
    </View>
  );
}
