import { Pressable, Text } from "react-native";

/** A text button whose accessible name includes the thing it acts on, e.g. "Delete Upper A". */
export function Action({
  label,
  name,
  disabled = false,
  onPress,
}: {
  label: string;
  name?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ? `${label} ${name}` : label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="mr-4 py-1"
    >
      <Text className={disabled ? "text-gray-400" : "text-blue-700"}>{label}</Text>
    </Pressable>
  );
}
