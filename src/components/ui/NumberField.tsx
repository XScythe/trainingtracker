import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

const format = (value: number | null) => (value === null ? "" : String(value));

function Stepper({ label, icon, disabled, onPress }: { label: string; icon: IconName; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className="items-center justify-center rounded-full border border-border bg-surface-raised active:opacity-80"
    >
      <Icon name={icon} color={disabled ? colors["text-subtle"] : colors.text} />
    </Pressable>
  );
}

/**
 * A bounded number with steppers; `null` when empty. The value given to `onChange` is always within `min`…`max`; what is
 * being typed stays on screen until the field is left.
 */
export function NumberField({
  label,
  name,
  value,
  onChange,
  min,
  max,
  step = 1,
  integer = false,
  autoFocus = false,
  onSubmit,
}: {
  label: string;
  name?: string | undefined;
  value: number | null;
  onChange: (value: number | null) => void;
  min: number;
  max: number;
  step?: number;
  /** Whole numbers only, e.g. reps. */
  integer?: boolean | undefined;
  /** Opens the keyboard on arrival, for a screen whose one job is this number. */
  autoFocus?: boolean;
  /** The keyboard's done key. */
  onSubmit?: () => void;
}) {
  // The typed text and the value it stood for: stale once the value changes any other way.
  const [draft, setDraft] = useState<{ text: string; value: number | null }>();
  // Android selects all again at the first layout while focused, so the next key would replace what is typed (the field's
  // height changes with its first character). It has selected the old value by the time focus is reported here.
  const [focused, setFocused] = useState(false);
  const precision = integer ? 1 : 1000;
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * precision) / precision));
  const accessibleName = name ? `${label} ${name}` : label;

  const move = (by: number) => {
    setDraft(undefined);
    onChange(value === null ? min : clamp(value + by));
  };
  const type = (text: string) => {
    const typed = Number(text.replace(",", "."));
    const next = text.trim() === "" ? null : Number.isFinite(typed) ? clamp(typed) : value;
    setDraft({ text, value: next });
    if (next !== value) onChange(next);
  };

  return (
    <View className="gap-1">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <View className="flex-row items-center gap-2">
        <Stepper label={`Decrease ${accessibleName}`} icon="minus" disabled={value !== null && value <= min} onPress={() => move(-step)} />
        <TextInput
          accessibilityLabel={accessibleName}
          value={draft && draft.value === value ? draft.text : format(value)}
          onChangeText={type}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setDraft(undefined);
          }}
          keyboardType={integer ? "number-pad" : "decimal-pad"}
          selectTextOnFocus={!focused}
          autoFocus={autoFocus}
          returnKeyType={onSubmit ? "done" : undefined}
          onSubmitEditing={onSubmit}
          style={{ minHeight: TOUCH_TARGET, fontVariant: ["tabular-nums"] }}
          className="flex-1 rounded-card border border-border bg-surface-raised px-3 text-center font-display text-title text-text"
        />
        <Stepper label={`Increase ${accessibleName}`} icon="plus" disabled={value !== null && value >= max} onPress={() => move(step)} />
      </View>
    </View>
  );
}
