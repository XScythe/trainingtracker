import { Pressable, Text, View } from "react-native";
import { GYM_PROFILE_PRESETS, type GymProfilePresetId } from "../domain/gym-profile";

export function GymProfilePresetPicker({ onPick }: { onPick: (id: GymProfilePresetId) => void }) {
  return (
    <View className="gap-3">
      {GYM_PROFILE_PRESETS.map((preset) => (
        <Pressable
          key={preset.id}
          accessibilityRole="button"
          accessibilityLabel={preset.label}
          onPress={() => onPick(preset.id)}
          className="rounded-lg border border-gray-400 px-6 py-3"
        >
          <Text>{preset.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
