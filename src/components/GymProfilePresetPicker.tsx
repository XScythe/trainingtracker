import { View } from "react-native";
import { GYM_PROFILE_PRESETS, type GymProfilePresetId } from "../domain/gym-profile";
import type { IconName } from "./ui/Icon";
import { ListRow } from "./ui/ListRow";

const ICONS: Record<GymProfilePresetId, IconName> = {
  commercial: "office-building-outline",
  "home-dumbbells": "dumbbell",
  bodyweight: "human-handsup",
  blank: "tune-variant",
};

/** The gyms a new Gym Profile starts from; what each has is on the page it opens. */
export function GymProfilePresetPicker({ onPick }: { onPick: (id: GymProfilePresetId) => void }) {
  return (
    <View>
      {GYM_PROFILE_PRESETS.map((preset) => (
        <ListRow key={preset.id} icon={ICONS[preset.id]} title={preset.label} onPress={() => onPick(preset.id)} />
      ))}
    </View>
  );
}
