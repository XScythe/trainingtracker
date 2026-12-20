import { Text, View } from "react-native";
import type { DeloadSuggestion as Suggestion } from "../domain/weekly-review";
import { TargetSources } from "./TargetSources";
import { SectionHeader } from "./ui/SectionHeader";

/** A Deload for the Exercises that stalled or tired, each with its reason, and where the reasoning comes from; nothing without one. */
export function DeloadSuggestion({ suggestion }: { suggestion: Suggestion | null }) {
  if (suggestion === null) return null;
  return (
    <View className="gap-2">
      <SectionHeader title="Deload suggested" />
      <View className="gap-1">
        {suggestion.reasons.map((reason) => (
          <Text key={reason.text} testID="deload-reason" className="font-body text-body text-text">
            {reason.text}
          </Text>
        ))}
        <TargetSources citations={suggestion.citations} note={suggestion.note} />
      </View>
    </View>
  );
}
