import type { ReactNode } from "react";
import { Text, View } from "react-native";

/** The heading of a section, with an optional action beside it; `testID` marks the title. */
export function SectionHeader({ title, action, testID }: { title: string; action?: ReactNode; testID?: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text testID={testID} accessibilityRole="header" className="flex-1 font-display text-heading text-text">
        {title}
      </Text>
      {action}
    </View>
  );
}
