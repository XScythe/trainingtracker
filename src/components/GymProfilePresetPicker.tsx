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

const summary = (equipment: readonly string[]) =>
  equipment.length === 0
    ? "Choose the equipment yourself"
    : equipment.length > 3
      ? `${equipment.slice(0, 3).join(", ")} and ${equipment.length - 3} more`
      : equipment.join(", ");

/** The gyms a new Gym Profile starts from, each with what it has. */
export function GymProfilePresetPicker({ onPick }: { onPick: (id: GymProfilePresetId) => void }) {
  return (
    <View>
      {GYM_PROFILE_PRESETS.map((preset) => (
        <ListRow
          key={preset.id}
          icon={ICONS[preset.id]}
          title={preset.label}
          subtitle={summary(preset.settings.equipment)}
          onPress={() => onPick(preset.id)}
        />
      ))}
    </View>
  );
}
