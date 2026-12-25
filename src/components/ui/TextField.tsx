import { Text, TextInput, View, type TextInputProps } from "react-native";
import { BUTTON_HEIGHT, colors } from "../../theme";

/** The room for a few lines of a text that is written rather than filled in, in dp. */
const TALL = 112;

/** A labelled text input; the label is its accessible name. `tall` leaves room for a few lines from the start. */
export function TextField({
  label,
  error,
  editable = true,
  tall = false,
  ...input
}: Omit<TextInputProps, "style" | "className"> & { label: string; error?: string | undefined; tall?: boolean }) {
  return (
    <View className="gap-1">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityState={{ disabled: !editable }}
        editable={editable}
        placeholderTextColor={colors["text-muted"]}
        style={{ minHeight: tall ? TALL : BUTTON_HEIGHT }}
        className={`rounded-control border bg-surface-raised px-4 py-2 font-body text-body ${error ? "border-danger" : "border-surface-raised"} ${
          editable ? "text-text" : "text-text-muted"
        }`}
        {...input}
      />
      {error && <Text className="font-body text-caption text-danger">{error}</Text>}
    </View>
  );
}
