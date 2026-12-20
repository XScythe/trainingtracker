import { Text, View } from "react-native";
import { Button } from "./Button";

/** A line that says what just happened, with the one action that takes it back. It goes in a screen's footer, above the primary action. */
export function Snackbar({ message, actionLabel, onAction }: { message: string; actionLabel: string; onAction: () => void }) {
  return (
    <View
      testID="snackbar"
      accessibilityLiveRegion="polite"
      className="flex-row items-center justify-between gap-2 rounded-card border border-border bg-surface-raised px-3 py-1"
    >
      <Text className="flex-1 font-body text-body text-text">{message}</Text>
      <Button shape="card" label={actionLabel} onPress={onAction} />
    </View>
  );
}
