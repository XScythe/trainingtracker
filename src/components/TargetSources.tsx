import { Text } from "react-native";
import type { ActiveTargets } from "../domain/goal-profile-targets";

/** Where a Goal Profile's range comes from, with the caveat on its evidence, if any. */
export function TargetSources({ citations, note }: Pick<ActiveTargets["reps"], "citations" | "note">) {
  return (
    <Text className="font-body text-caption text-text-muted">
      {`Source: ${citations.map((c) => c.source).join(", ")}${note ? ` (${note})` : ""}`}
    </Text>
  );
}
