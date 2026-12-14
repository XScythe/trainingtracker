import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { TOUCH_TARGET } from "../../theme";

/**
 * The big number typed into. Focusing it selects what is there, so a pre-filled load or rep count is replaced, not typed
 * into. Android selects all again at the first layout while focused, so the next key would replace what is typed (the
 * field's height changes with its first character): it selects only until focus is reported, as NumberField does.
 */
function TypedNumber({
  accessibleName,
  value,
  onChangeText,
  className,
}: {
  accessibleName: string | undefined;
  value: string;
  onChangeText: (text: string) => void;
  className: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      accessibilityLabel={accessibleName}
      value={value}
      onChangeText={onChangeText}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      selectTextOnFocus={!focused}
      keyboardType="decimal-pad"
      style={{ minHeight: TOUCH_TARGET, fontVariant: ["tabular-nums"] }}
      className={className}
    />
  );
}

/**
 * A number to read at a glance; `highlight` for a Personal Record or progress. Without a `label` the row or column around it
 * says what it is, on screen and to a screen reader. `align="end"` right-aligns it in a column. With `onChangeText` it is typed straight
 * into the big number, named by `label` and `name` (e.g. "Reps Bench Press"); put the unit in the label then.
 */
export function NumberDisplay({
  label,
  value,
  unit,
  size = "display",
  highlight = false,
  align = "center",
  testID,
  name,
  onChangeText,
}: {
  label?: string | undefined;
  value: string;
  unit?: string | undefined;
  size?: "display" | "title";
  highlight?: boolean;
  align?: "center" | "end";
  testID?: string;
  name?: string;
  onChangeText?: (text: string) => void;
}) {
  const number = `font-display ${size === "display" ? "text-display" : "text-title"} ${highlight ? "text-accent" : "text-text"}`;
  if (onChangeText) {
    return (
      <View testID={testID} className="flex-1 items-center gap-1">
        <Text className="font-body text-caption text-text-muted">{label}</Text>
        <TypedNumber
          accessibleName={name ? [label, name].filter(Boolean).join(" ") : label}
          value={value}
          onChangeText={onChangeText}
          className={`self-stretch rounded-card border border-border bg-surface-raised px-2 py-0 text-center ${number}`}
        />
      </View>
    );
  }
  return (
    <View
      testID={testID}
      accessible={label !== undefined}
      accessibilityLabel={label === undefined ? undefined : [label, value, unit].filter(Boolean).join(" ")}
      className={align === "end" ? "items-end" : "items-center"}
    >
      {label !== undefined && <Text className="font-body text-caption text-text-muted">{label}</Text>}
      <View className={`flex-row flex-wrap items-baseline gap-1 ${align === "end" ? "justify-end" : "justify-center"}`}>
        <Text style={{ fontVariant: ["tabular-nums"] }} className={number}>
          {value}
        </Text>
        {unit && <Text className="font-display text-heading text-text-muted">{unit}</Text>}
      </View>
    </View>
  );
}
