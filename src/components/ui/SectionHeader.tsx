import type { ReactNode } from "react";
import { Text, View } from "react-native";

/** The heading of a section, with an optional action beside it. */
export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text accessibilityRole="header" className="flex-1 font-display text-heading uppercase text-text">
        {title}
      </Text>
      {action}
    </View>
  );
}
