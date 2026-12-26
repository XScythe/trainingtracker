import { Text, View } from "react-native";
import { colors } from "../theme";
import { Icon } from "./ui/Icon";

/** The range to be in, as the target sign and its figures; `spoken` says it in full to a screen reader. */
export function TargetRange({ text, spoken }: { text: string; spoken: string }) {
  return (
    <View accessible accessibilityLabel={spoken} className="flex-row items-center gap-1">
      <Icon name="target" size={16} color={colors["text-muted"]} />
      <Text style={{ fontVariant: ["tabular-nums"] }} className="font-strong text-caption text-text-muted">
        {text}
      </Text>
    </View>
  );
}
