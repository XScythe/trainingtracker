import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { presetSettings, type GymProfilePresetId } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { FirstWeighInStep } from "./FirstWeighInStep";
import { GymProfileEditor } from "./GymProfileEditor";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { ReportableView } from "./ReportableView";

export function GymProfileGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  // Onboarding: the first Gym Profile, then the optional first Weigh-in. Once there is a Gym Profile, neither shows again.
  const [step, setStep] = useState<"gym-profile" | "weigh-in" | "done">(() => (api.listGymProfiles().length > 0 ? "done" : "gym-profile"));
  const [preset, setPreset] = useState<GymProfilePresetId>();

  if (step === "done") return <>{children}</>;
  if (step === "weigh-in") return <FirstWeighInStep onDone={() => setStep("done")} />;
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
            setStep("weigh-in");
          }}
        />
      </View>
    </ReportableView>
  );
}
