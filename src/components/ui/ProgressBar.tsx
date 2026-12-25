import { View } from "react-native";

/**
 * How far something is, from 0 to 1, as a thin bar filled in `accent`. It only draws: the text beside it says the same, so a screen
 * reader passes it by.
 */
export function ProgressBar({
  value,
  tone = "accent",
  testID,
}: {
  value: number;
  /** `info` for a rest running, which is not progress. */
  tone?: "accent" | "info";
  testID?: string;
}) {
  const filled = Math.min(1, Math.max(0, value));
  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className="h-1.5 overflow-hidden rounded-full bg-surface-raised"
    >
      <View style={{ width: `${filled * 100}%` }} className={`h-1.5 rounded-full ${tone === "info" ? "bg-info" : "bg-accent"}`} />
    </View>
  );
}
