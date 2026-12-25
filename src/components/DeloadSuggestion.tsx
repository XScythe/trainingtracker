import { Text, View } from "react-native";
import type { DeloadSuggestion as Suggestion } from "../domain/weekly-review";
import { Card } from "./ui/Card";
import { IconHeader } from "./ui/IconHeader";

/** A Deload for the Exercises that stalled or tired, each with its reason; nothing without one. */
export function DeloadSuggestion({ suggestion }: { suggestion: Suggestion | null }) {
  if (suggestion === null) return null;
  return (
    <Card>
      <IconHeader icon="battery-charging-low" title="Deload suggested" />
      {suggestion.reasons.map(({ name, text }) => (
        <View key={`${name} ${text}`} testID="deload-reason" accessible accessibilityLabel={`${name}: ${text}`}>
          <Text className="font-strong text-body text-text">{name}</Text>
          <Text className="font-body text-caption text-text-muted">{text}</Text>
        </View>
      ))}
    </Card>
  );
}
