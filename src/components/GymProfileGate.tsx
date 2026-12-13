import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { presetSettings, type GymProfilePresetId } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { GymProfileEditor } from "./GymProfileEditor";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { ReportableView } from "./ReportableView";

export function GymProfileGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  const [done, setDone] = useState(() => api.listGymProfiles().length > 0);
  const [preset, setPreset] = useState<GymProfilePresetId>();

  if (done) return <>{children}</>;
  if (!preset) {
    return (
      <ReportableView source={["first-run", "gym-profile-presets"]}>
        <View className="flex-1 justify-center bg-white p-6">
          <Text className="mb-6 text-center text-2xl font-bold">Set up your first Gym Profile</Text>
          <GymProfilePresetPicker onPick={setPreset} />
        </View>
      </ReportableView>
    );
  }
  return (
    <ReportableView source={["first-run", "gym-profile"]}>
      <View className="flex-1 bg-white">
        <Text className="px-4 pt-4 text-xl font-bold">Your Gym Profile</Text>
        <GymProfileEditor
          initial={presetSettings(preset)}
          submitLabel="Save and continue"
          onSubmit={(settings) => {
            api.createGymProfile(settings);
            setDone(true);
          }}
        />
      </View>
    </ReportableView>
  );
}
