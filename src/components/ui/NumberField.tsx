import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { typedNumber } from "../../domain/units";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

const SHAPES = { pill: "rounded-full", card: "rounded-card" };

function Stepper({
  label,
  icon,
  shape,
  disabled,
  onPress,
}: {
  label: string;
  icon: IconName;
  shape: keyof typeof SHAPES;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className={`items-center justify-center border border-border bg-surface-raised active:opacity-80 ${SHAPES[shape]}`}
    >
      <Icon name={icon} color={disabled ? colors["text-subtle"] : colors.text} />
    </Pressable>
  );
}

/**
 * A number with steppers, held as the field's text: `""` when empty. Typing reaches `onChange` as typed, never clamped
 * or rounded, so the screen judges what is shown (`typedNumber` reads it). `min`, `max` and `integer` bound what the
 * steppers write; they are off while the text is not a number.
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
  shape = "pill",
}: {
  label: string;
  name?: string | undefined;
  value: string;
  onChange: (text: string) => void;
  min: number;
  max: number;
  step?: number;
  /** Whole numbers only, e.g. reps. */
  integer?: boolean | undefined;
  /** Opens the keyboard on arrival, for a screen whose one job is this number. */
  autoFocus?: boolean;
  /** The keyboard's done key. */
  onSubmit?: () => void;
  /** The steppers' shape, as `Button`'s. */
  shape?: keyof typeof SHAPES | undefined;
}) {
  // Android selects all again at the first layout while focused, so the next key would replace what is typed (the field's
  // height changes with its first character). It has selected the old value by the time focus is reported here.
  const [focused, setFocused] = useState(false);
  const blank = value.trim() === "";
  const number = typedNumber(value);
  const unreadable = !blank && Number.isNaN(number);
  // What a stepper writes keeps six decimals: more than a weight or distance is typed to, without floating point residue.
  const precision = integer ? 1 : 1_000_000;
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * precision) / precision));
  const accessibleName = name ? `${label} ${name}` : label;
  const move = (by: number) => onChange(String(blank ? min : clamp(number + by)));

  return (
    <View className="gap-1">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <View className="flex-row items-center gap-2">
        <Stepper
          shape={shape}
          label={`Decrease ${accessibleName}`}
          icon="minus"
          disabled={unreadable || number <= min}
          onPress={() => move(-step)}
        />
        <TextInput
          accessibilityLabel={accessibleName}
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType={integer ? "number-pad" : "decimal-pad"}
          selectTextOnFocus={!focused}
          autoFocus={autoFocus}
          returnKeyType={onSubmit ? "done" : undefined}
          onSubmitEditing={onSubmit}
          // Android keeps a drag on a single-line field whose text is centred, so a sheet or screen would not scroll from
          // it: a multiline one wraps to its own width and lets the drag go. Return still submits and types no new line.
          multiline
          submitBehavior="blurAndSubmit"
          textAlignVertical="center"
          style={{ minHeight: TOUCH_TARGET, fontVariant: ["tabular-nums"] }}
          className="flex-1 rounded-card border border-border bg-surface-raised px-3 text-center font-display text-title text-text"
        />
        <Stepper
          shape={shape}
          label={`Increase ${accessibleName}`}
          icon="plus"
          disabled={unreadable || number >= max}
          onPress={() => move(step)}
        />
      </View>
    </View>
  );
}
