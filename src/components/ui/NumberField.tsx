import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { LONGEST_NUMBER, typedNumber } from "../../domain/units";
import { BUTTON_HEIGHT, colors } from "../../theme";
import { Icon, type IconName } from "./Icon";

/** The − or + of a field. */
export function Stepper({
  label,
  icon,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: BUTTON_HEIGHT, minWidth: BUTTON_HEIGHT }}
      className="items-center justify-center rounded-control bg-surface-raised active:opacity-80"
    >
      <Icon name={icon} color={disabled ? colors["text-subtle"] : colors.text} />
    </Pressable>
  );
}

/** The steppers and the number of an inline field, in dp: half a sheet on a 320 dp screen is left to its label. */
const INLINE_WIDTH = 176;

/**
 * A number with steppers, held as the field's text: `""` when empty. Typing reaches `onChange` as typed, never clamped
 * or rounded, so the screen judges what is shown (`typedNumber` reads it). `min`, `max` and `integer` bound what the
 * steppers write; they are off while the text is not a number. `inline` puts the label beside it, for one of several in a form.
 */
export function NumberField({
  label,
  name,
  value,
  onChange,
  min,
  max,
  start,
  step = 1,
  integer = false,
  inline = false,
  autoFocus = false,
  onSubmit,
}: {
  label: string;
  name?: string | undefined;
  value: string;
  onChange: (text: string) => void;
  min: number;
  max: number;
  /** With null they are off then: any number would be a guess. Else what the steppers count from while the field is blank, and what stands in it dimmed, such as the last weight. */
  start?: number | null | undefined;
  step?: number;
  /** Whole numbers only, e.g. reps. */
  integer?: boolean | undefined;
  inline?: boolean;
  /** Opens the keyboard on arrival, for a screen whose one job is this number. */
  autoFocus?: boolean;
  /** The keyboard's done key. */
  onSubmit?: () => void;
}) {
  // Android selects all again at the first layout while focused, so the next key would replace what is typed (the field's
  // height changes with its first character). It has selected the old value by the time focus is reported here.
  const [focused, setFocused] = useState(false);
  const blank = value.trim() === "";
  const number = typedNumber(value);
  const unreadable = blank ? start === null : Number.isNaN(number);
  // What a stepper writes keeps six decimals: more than a weight or distance is typed to, without floating point residue.
  const precision = integer ? 1 : 1_000_000;
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * precision) / precision));
  const accessibleName = name ? `${label} ${name}` : label;
  const move = (by: number) => onChange(String(blank && typeof start !== "number" ? min : clamp((blank ? start! : number) + by)));

  return (
    <View className={inline ? "flex-row items-center gap-2" : "gap-1"}>
      <Text className={inline ? "flex-1 font-body text-body text-text" : "font-body text-caption text-text-muted"}>{label}</Text>
      <View style={inline ? { width: INLINE_WIDTH } : undefined} className={`flex-row items-center ${inline ? "gap-1.5" : "gap-2"}`}>
        <Stepper label={`Decrease ${accessibleName}`} icon="minus" disabled={unreadable || number <= min} onPress={() => move(-step)} />
        <TextInput
          accessibilityLabel={accessibleName}
          value={value}
          placeholder={start === undefined || start === null ? undefined : String(start)}
          placeholderTextColor={colors["text-muted"]}
          maxLength={LONGEST_NUMBER}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // A larger "102.5" would wrap in the narrow field and make the row higher.
          maxFontSizeMultiplier={inline ? 1.1 : undefined}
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
          // Blank it is drawn higher than filled: it has the room of both.
          style={{ minHeight: inline ? BUTTON_HEIGHT : 56, fontVariant: ["tabular-nums"] }}
          className={`flex-1 rounded-control bg-surface-raised text-center font-display text-text ${inline ? "px-1 text-heading" : "px-3 text-title"}`}
        />
        <Stepper label={`Increase ${accessibleName}`} icon="plus" disabled={unreadable || number >= max} onPress={() => move(step)} />
      </View>
    </View>
  );
}
