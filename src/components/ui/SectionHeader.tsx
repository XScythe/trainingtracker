import type { ReactNode } from "react";
import { Text, View } from "react-native";

/**
 * The heading of a section, with an optional action beside it; `testID` marks the title. `variant="title"` is for the
 * title of a screen or sheet.
 */
export function SectionHeader({
  title,
  action,
  testID,
  variant = "heading",
}: {
  title: string;
  action?: ReactNode;
  testID?: string;
  variant?: "title" | "heading";
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text
        testID={testID}
        accessibilityRole="header"
        className={`flex-1 font-display text-text ${variant === "title" ? "text-title" : "text-heading"}`}
      >
        {title}
      </Text>
      {action}
    </View>
  );
}
