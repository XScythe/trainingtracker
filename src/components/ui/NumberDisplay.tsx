import { Text, TextInput, View } from "react-native";
import { TOUCH_TARGET } from "../../theme";

/**
 * A number to read at a glance; `highlight` for a Personal Record or progress. With `onChangeText` it is typed straight
 * into the big number, named by `label` and `name` (e.g. "Reps Bench Press"); put the unit in the label then.
 */
export function NumberDisplay({
  label,
  value,
  unit,
  size = "display",
  highlight = false,
  testID,
  name,
  onChangeText,
  onFocus,
}: {
  label: string;
  value: string;
  unit?: string;
  size?: "display" | "title";
  highlight?: boolean;
  testID?: string;
  name?: string;
  onChangeText?: (text: string) => void;
  onFocus?: () => void;
}) {
  const number = `font-display ${size === "display" ? "text-display" : "text-title"} ${highlight ? "text-accent" : "text-text"}`;
  if (onChangeText) {
    return (
      <View testID={testID} className="flex-1 items-center gap-1">
        <Text className="font-body text-caption text-text-muted">{label}</Text>
        <TextInput
          accessibilityLabel={name ? `${label} ${name}` : label}
          value={value}
          onChangeText={onChangeText}
          onFocus={onFocus}
          keyboardType="decimal-pad"
          style={{ minHeight: TOUCH_TARGET, fontVariant: ["tabular-nums"] }}
          className={`self-stretch rounded-card border border-border bg-surface-raised px-2 py-0 text-center ${number}`}
        />
      </View>
    );
  }
  return (
    <View testID={testID} accessible accessibilityLabel={[label, value, unit].filter(Boolean).join(" ")} className="items-center">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <View className="flex-row items-baseline gap-1">
        <Text style={{ fontVariant: ["tabular-nums"] }} className={number}>
          {value}
        </Text>
        {unit && <Text className="font-display text-heading text-text-muted">{unit}</Text>}
      </View>
    </View>
  );
}
