import { useState, type ComponentRef, type Ref } from "react";
import { Text, TextInput, View } from "react-native";
import { ROW_HEIGHT, TOUCH_TARGET } from "../../theme";

/**
 * The big number typed into. Focusing it selects what is there, so a pre-filled load or rep count is replaced, not typed
 * into. Android selects all again at the first layout while focused, so the next key would replace what is typed (the
 * field's height changes with its first character): it selects only until focus is reported, as NumberField does.
 */
function TypedNumber({
  accessibleName,
  value,
  onChangeText,
  onBlur,
  inputRef,
  height = TOUCH_TARGET,
  className,
}: {
  accessibleName: string | undefined;
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: (() => void) | undefined;
  inputRef?: Ref<ComponentRef<typeof TextInput>> | undefined;
  height?: number;
  className: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      ref={inputRef}
      accessibilityLabel={accessibleName}
      value={value}
      onChangeText={onChangeText}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        onBlur?.();
      }}
      selectTextOnFocus={!focused}
      keyboardType="decimal-pad"
      // A field drawn lower than a press area takes its taps from just above and below it too.
      hitSlop={{ top: (TOUCH_TARGET - height) / 2, bottom: (TOUCH_TARGET - height) / 2 }}
      style={{ minHeight: height, fontVariant: ["tabular-nums"] }}
      className={className}
    />
  );
}

/**
 * A number to read at a glance; `highlight` for a Personal Record or progress. Without a `label` the row or column around it
 * says what it is, on screen and to a screen reader. `align="end"` right-aligns it in a column. With `onChangeText` it is typed straight
 * into the big number, named by `label` and `name` (e.g. "Reps Bench Press"); put the unit in the label then.
 *
 * `size="row"` is a number typed into a row of a set table: the column says what it is, so `label` is its accessible name
 * only. `muted` dims it, as a logged set's is.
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
  onBlur,
  inputRef,
  muted = false,
}: {
  label?: string | undefined;
  value: string;
  unit?: string | undefined;
  size?: "display" | "title" | "row";
  highlight?: boolean;
  align?: "center" | "end";
  testID?: string;
  name?: string;
  onChangeText?: (text: string) => void;
  onBlur?: () => void;
  inputRef?: Ref<ComponentRef<typeof TextInput>> | undefined;
  muted?: boolean;
}) {
  const scale = size === "display" ? "text-display" : size === "title" ? "text-title" : "text-row";
  const number = `font-display ${scale} ${highlight ? "text-accent" : muted ? "text-text-muted" : "text-text"}`;
  const accessibleName = name ? [label, name].filter(Boolean).join(" ") : label;
  if (onChangeText && size === "row") {
    return (
      <View testID={testID}>
        <TypedNumber
          accessibleName={accessibleName}
          value={value}
          onChangeText={onChangeText}
          onBlur={onBlur}
          inputRef={inputRef}
          height={ROW_HEIGHT}
          className={`self-stretch rounded-card border px-1 py-0 text-center ${muted ? "border-bg" : "border-border bg-surface-raised"} ${number}`}
        />
      </View>
    );
  }
  if (onChangeText) {
    return (
      <View testID={testID} className="flex-1 items-center gap-1">
        <Text className="font-body text-caption text-text-muted">{label}</Text>
        <TypedNumber
          accessibleName={accessibleName}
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
