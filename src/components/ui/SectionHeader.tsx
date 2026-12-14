import type { ReactNode } from "react";
import { Text, View } from "react-native";

/**
 * The heading of a section, with an optional action beside it; `testID` marks the title. `variant="title"` is for the
 * title of a screen or sheet, and `align="center"` centers it, for a step whose content is centered.
 */
export function SectionHeader({
  title,
  action,
  testID,
  variant = "heading",
  align = "start",
}: {
  title: string;
  action?: ReactNode;
  testID?: string;
  variant?: "title" | "heading";
  align?: "start" | "center";
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text
        testID={testID}
        accessibilityRole="header"
        className={`flex-1 font-display text-text ${variant === "title" ? "text-title" : "text-heading"} ${align === "center" ? "text-center" : ""}`}
      >
        {title}
      </Text>
      {action}
    </View>
  );
}
