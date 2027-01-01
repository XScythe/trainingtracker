import { useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from "react";
import { Keyboard, Text, TextInput, View } from "react-native";
import { LONGEST_NUMBER } from "../../domain/units";
import { colors, TOUCH_TARGET } from "../../theme";

/** Stands where a number is still to be typed, so that the field is seen. */
const BLANK = "–";

/**
 * The big number typed into. Focusing it selects what is there, so a pre-filled load or rep count is replaced, not typed
 * into. Android selects all again at the first layout while focused, so the next key would replace what is typed (the
 * field's height changes with its first character): it selects only until focus is reported, as NumberField does.
 *
 * A tap on the field that took the focus without the keyboard selects it all too, as a tap that brings the keyboard up always
 * does; Android alone would put the cursor inside the number, and 5 typed over 4 would read 54.
 */
export function TypedNumber({
  accessibleName,
  value,
  onChangeText,
  onBlur,
  onFocus,
  inputRef,
  softKeyboard = true,
  fontSize,
  className,
}: {
  accessibleName: string | undefined;
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: (() => void) | undefined;
  onFocus?: (() => void) | undefined;
  inputRef?: Ref<ComponentRef<typeof TextInput>> | undefined;
  /** False while focus is given without opening the keyboard. */
  softKeyboard?: boolean | undefined;
  /** Replaces the size of `className`, in dp, for a number shrunk to fit; it does not grow with the system's text size then. */
  fontSize?: number;
  className: string;
}) {
  const [focused, setFocused] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  useImperativeHandle(inputRef, () => field.current!);
  return (
    <TextInput
      ref={field}
      accessibilityLabel={accessibleName}
      value={value}
      placeholder={BLANK}
      placeholderTextColor={colors["text-muted"]}
      maxLength={LONGEST_NUMBER}
      onChangeText={onChangeText}
      onPress={() => {
        if (!Keyboard.isVisible()) field.current?.setSelection(0, value.length);
      }}
      onFocus={() => {
        setFocused(true);
        onFocus?.();
      }}
      onBlur={() => {
        setFocused(false);
        onBlur?.();
      }}
      selectTextOnFocus={!focused}
      showSoftInputOnFocus={softKeyboard}
      keyboardType="decimal-pad"
      underlineColorAndroid="transparent"
      // Android keeps a drag on a single-line field whose text is centred, so the screen would not scroll from it: multiline, as
      // NumberField's is. Return still submits and types no new line.
      multiline
      submitBehavior="blurAndSubmit"
      textAlignVertical="center"
      allowFontScaling={fontSize === undefined}
      style={{ minHeight: TOUCH_TARGET, fontVariant: ["tabular-nums"], ...(fontSize && { fontSize, lineHeight: fontSize * 1.05 }) }}
      className={className}
    />
  );
}

const SCALES = { display: "text-display", title: "text-title", heading: "text-heading", row: "text-row" };

/**
 * A number to read at a glance; `highlight` for a Personal Record or progress. Without a `label` the row or column around it
 * says what it is, on screen and to a screen reader. `align="end"` right-aligns it in a column. With `onChangeText` it is typed straight
 * into the big number, named by `label` and `name` (e.g. "Reps Bench Press"); put the unit in the label then.
 *
 * `size="row"` is a number typed into a row of a set table: the column says what it is, so `label` is its accessible name
 * only. Its field is a 48 dp press area with a 36 dp box drawn inside it. `muted` dims it, as a logged set's is.
 * `softKeyboard={false}` while it is focused from code without opening the keyboard.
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
  softKeyboard,
  muted = false,
  oneLine = false,
}: {
  label?: string | undefined;
  value: string;
  unit?: string | undefined;
  size?: "display" | "title" | "heading" | "row";
  highlight?: boolean;
  align?: "center" | "end";
  testID?: string;
  name?: string;
  onChangeText?: (text: string) => void;
  onBlur?: () => void;
  inputRef?: Ref<ComponentRef<typeof TextInput>> | undefined;
  softKeyboard?: boolean | undefined;
  muted?: boolean;
  /** Beside others of its kind: it is made smaller rather than broken over two lines. */
  oneLine?: boolean;
}) {
  const scale = SCALES[size];
  const number = `font-display ${scale} ${highlight ? "text-accent" : muted ? "text-text-muted" : "text-text"}`;
  const accessibleName = name ? [label, name].filter(Boolean).join(" ") : label;
  if (onChangeText && size === "row") {
    return (
      <View testID={testID} className="justify-center">
        <View className={`absolute inset-x-0.5 inset-y-1.5 rounded-cell ${muted ? "" : "bg-surface-raised"}`} />
        <TypedNumber
          accessibleName={accessibleName}
          value={value}
          onChangeText={onChangeText}
          onBlur={onBlur}
          inputRef={inputRef}
          softKeyboard={softKeyboard}
          className={`self-stretch px-1 py-0 text-center ${number}`}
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
          className={`self-stretch rounded-card bg-surface-raised px-2 py-0 text-center ${number}`}
        />
      </View>
    );
  }
  const unitText = `font-strong ${size === "heading" ? "text-body" : "text-heading"} text-text-muted`;
  return (
    <View
      testID={testID}
      accessible={label !== undefined}
      accessibilityLabel={label === undefined ? undefined : [label, value, unit].filter(Boolean).join(" ")}
      className={align === "end" ? "items-end" : "items-center"}
    >
      {label !== undefined && <Text className="font-body text-caption text-text-muted">{label}</Text>}
      {oneLine ? (
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontVariant: ["tabular-nums"] }} className={number}>
          {value}
          {unit && <Text className={unitText}>{` ${unit}`}</Text>}
        </Text>
      ) : (
        <View className={`flex-row flex-wrap items-baseline gap-1 ${align === "end" ? "justify-end" : "justify-center"}`}>
          <Text style={{ fontVariant: ["tabular-nums"] }} className={number}>
            {value}
          </Text>
          {unit && <Text className={unitText}>{unit}</Text>}
        </View>
      )}
    </View>
  );
}
