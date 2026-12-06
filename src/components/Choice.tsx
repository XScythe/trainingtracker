import { Pressable, Text } from "react-native";

/** One option of a single choice, shown as a chip; its accessible name includes what it is for, e.g. "Drop Bench Press". */
export function Choice({ label, name, checked, onPress }: { label: string; name?: string; checked: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={name ? `${label} ${name}` : label}
      accessibilityState={{ checked }}
      onPress={onPress}
      className={`mb-2 mr-2 rounded-full border px-3 py-1 ${checked ? "border-blue-700 bg-blue-700" : "border-gray-400"}`}
    >
      <Text className={checked ? "text-white" : "text-gray-800"}>{label}</Text>
    </Pressable>
  );
}
