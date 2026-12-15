import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Text } from "react-native";
import type { Program } from "../data/api";
import { presetSettings, type GymProfilePresetId } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { FirstWeighInStep } from "./FirstWeighInStep";
import { GymProfileEditor } from "./GymProfileEditor";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { ReportableView } from "./ReportableView";
import { StarterProgramStep } from "./StarterProgramStep";
import { Screen } from "./ui/Screen";

/**
 * Opens a Program in the Program Builder, over Home. It goes after the app's navigator, so that its effect runs once
 * the navigator is there to push onto.
 */
function OpenProgram({ id }: { id: Program["id"] }) {
  const router = useRouter();
  useEffect(() => {
    router.push({ pathname: "/programs/[id]", params: { id } });
  }, [router, id]);
  return null;
}

export function GymProfileGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  // Onboarding: the first Gym Profile, the optional first Weigh-in, then a suggested Starter Program. Once there is a Gym
  // Profile, none of them shows again.
  const [step, setStep] = useState<"gym-profile" | "weigh-in" | "starter-program" | "done">(() =>
    api.listGymProfiles().length > 0 ? "done" : "gym-profile",
  );
  const [programToEdit, setProgramToEdit] = useState<Program["id"]>();
  const [preset, setPreset] = useState<GymProfilePresetId>();

  if (step === "done") {
    return (
      <>
        {children}
        {programToEdit && <OpenProgram id={programToEdit} />}
      </>
    );
  }
  if (step === "weigh-in") return <FirstWeighInStep onDone={() => setStep("starter-program")} />;
  if (step === "starter-program") {
    return (
      <StarterProgramStep
        onDone={(id) => {
          setProgramToEdit(id);
          setStep("done");
        }}
      />
    );
  }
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
          setStep("weigh-in");
        }}
      />
    </ReportableView>
  );
}
