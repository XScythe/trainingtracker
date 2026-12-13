import { useState, type ReactNode } from "react";
import { Text } from "react-native";
import { presetSettings, type GymProfilePresetId } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { GymProfileEditor } from "./GymProfileEditor";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { ReportableView } from "./ReportableView";
import { Screen } from "./ui/Screen";

export function GymProfileGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  const [done, setDone] = useState(() => api.listGymProfiles().length > 0);
  const [preset, setPreset] = useState<GymProfilePresetId>();

  if (done) return <>{children}</>;
  if (!preset) {
    return (
      <ReportableView source={["first-run", "gym-profile-presets"]}>
        <Screen topInset>
          <Text className="text-center font-display text-title text-text">Set up your first Gym Profile</Text>
          <GymProfilePresetPicker onPick={setPreset} />
        </Screen>
      </ReportableView>
    );
  }
  return (
    <ReportableView source={["first-run", "gym-profile"]}>
      <GymProfileEditor
        title="Your Gym Profile"
        initial={presetSettings(preset)}
        submitLabel="Save and continue"
        onSubmit={(settings) => {
          api.createGymProfile(settings);
          setDone(true);
        }}
      />
    </ReportableView>
  );
}
