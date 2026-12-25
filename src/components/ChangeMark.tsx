import { Text, View } from "react-native";
import type { Verdict } from "../domain/session-report";
import { colors } from "../theme";
import { Icon, type IconName } from "./ui/Icon";

const SIGNS: Record<Verdict, IconName> = { better: "arrow-up-bold", worse: "arrow-down-bold", same: "equal" };

/**
 * How something went against last time, as an arrow with how much. Up is better, and in `accent`; down is information and no error,
 * so it is muted, as `neutral` is for what is neither, such as a longer Session. `accessibilityLabel` says it in words; without one
 * what is around it does.
 */
export function ChangeMark({
  verdict,
  text,
  neutral = false,
  record = false,
  accessibilityLabel,
  testID,
}: {
  verdict: Verdict;
  text?: string | undefined;
  neutral?: boolean;
  /** A Personal Record: a trophy in the arrow's place. */
  record?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const progress = record || (verdict === "better" && !neutral);
  return (
    <View
      testID={testID}
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityLiveRegion={record ? "polite" : "none"}
      className="flex-row items-center gap-0.5"
    >
      <Icon name={record ? "trophy" : SIGNS[verdict]} size={16} color={colors[progress ? "accent" : "text-muted"]} />
      {text !== undefined && (
        <Text
          style={{ fontVariant: ["tabular-nums"] }}
          className={`font-strong text-caption ${progress ? "text-accent" : "text-text-muted"}`}
        >
          {text}
        </Text>
      )}
    </View>
  );
}
