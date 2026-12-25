import { Text, TextInput, View, type TextInputProps } from "react-native";
import { BUTTON_HEIGHT, colors } from "../../theme";

/** A labelled text input; the label is its accessible name. */
export function TextField({
  label,
  error,
  editable = true,
  ...input
}: Omit<TextInputProps, "style" | "className"> & { label: string; error?: string | undefined }) {
  return (
    <View className="gap-1">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityState={{ disabled: !editable }}
        editable={editable}
        placeholderTextColor={colors["text-muted"]}
        style={{ minHeight: BUTTON_HEIGHT }}
        className={`rounded-control border bg-surface-raised px-4 py-2 font-body text-body ${error ? "border-danger" : "border-surface-raised"} ${
          editable ? "text-text" : "text-text-muted"
        }`}
        {...input}
      />
      {error && <Text className="font-body text-caption text-danger">{error}</Text>}
    </View>
  );
}
