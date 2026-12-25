import { useRef, type ComponentRef } from "react";
import { Pressable, TextInput, View, type TextInputProps } from "react-native";
import { BUTTON_HEIGHT, colors, TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";

/**
 * What is searched for: a magnifier, the text, and a ✕ that empties it and leaves the keyboard up. It has no label above it: `label`
 * stands in it until something is typed, and is its accessible name. Stands in `Screen`'s `header` with `headerStays`.
 */
export function SearchField({
  label,
  ...input
}: Pick<TextInputProps, "testID" | "autoFocus" | "onFocus"> & { label: string; value: string; onChangeText: (text: string) => void }) {
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <View style={{ minHeight: BUTTON_HEIGHT }} className="flex-row items-center rounded-control bg-surface-raised pl-3">
      <Icon name="magnify" color={colors["text-muted"]} />
      <TextInput
        ref={field}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors["text-muted"]}
        autoCorrect={false}
        returnKeyType="search"
        style={{ minHeight: BUTTON_HEIGHT }}
        className="flex-1 px-2 py-2 font-body text-body text-text"
        {...input}
      />
      {input.value !== "" && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => {
            input.onChangeText("");
            field.current?.focus();
          }}
          style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
          className="items-center justify-center active:opacity-80"
        >
          <Icon name="close" size={20} color={colors["text-muted"]} />
        </Pressable>
      )}
    </View>
  );
}
