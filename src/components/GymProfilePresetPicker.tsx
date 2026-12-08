import { View } from "react-native";
import { GYM_PROFILE_PRESETS, type GymProfilePresetId } from "../domain/gym-profile";
import { Button } from "./ui/Button";

export function GymProfilePresetPicker({ onPick }: { onPick: (id: GymProfilePresetId) => void }) {
  return (
    <View className="gap-2">
      {GYM_PROFILE_PRESETS.map((preset) => (
        <Button key={preset.id} label={preset.label} onPress={() => onPick(preset.id)} />
      ))}
    </View>
  );
}
