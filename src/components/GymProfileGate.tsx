import { useRouter } from "expo-router";
import { use, useCallback, useEffect, useState, type ReactNode } from "react";
import { Text } from "react-native";
import type { PendingOnboardingStep, Program } from "../data/api";
import { presetSettings, type GymProfileSettings } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { FirstWeighInStep } from "./FirstWeighInStep";
import { GymProfileEditor } from "./GymProfileEditor";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { ReportableView } from "./ReportableView";
import { StarterProgramStep } from "./StarterProgramStep";
import { StepBefore } from "./stepBefore";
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
  // Onboarding: the first Gym Profile, the optional first Weigh-in, then a suggested Starter Program. The step still to be
  // answered is saved, so closing the app comes back to it; once all are answered, none of them shows again.
  const [step, setStep] = useState<"gym-profile" | PendingOnboardingStep | "done">(() => {
    if (api.listGymProfiles().length === 0) return "gym-profile";
    const pending = api.getPendingOnboardingStep();
    // A Weigh-in saved just before the app closed has answered its step.
    if (pending === "weigh-in" && api.listWeighIns().length > 0) return "starter-program";
    return pending ?? "done";
  });
  const advance = (next: PendingOnboardingStep | null) => {
    api.setPendingOnboardingStep(next);
    setStep(next ?? "done");
  };
  const [programToEdit, setProgramToEdit] = useState<Program["id"]>();
  const [blank, setBlank] = useState(false);
  const before = use(StepBefore);
  const choosePreset = useCallback(() => setBlank(false), []);
  const save = (settings: GymProfileSettings) => {
    // Saved first, so that no close between the two can leave a Gym Profile with no step pending.
    api.setPendingOnboardingStep("weigh-in");
    api.createGymProfile(settings);
    setStep("weigh-in");
  };

  if (step === "done") {
    return (
      <>
        {children}
        {programToEdit && <OpenProgram id={programToEdit} />}
      </>
    );
  }
  if (step === "weigh-in") return <FirstWeighInStep onDone={() => advance("starter-program")} />;
  if (step === "starter-program") {
    return (
      <StarterProgramStep
        onDone={(id) => {
          setProgramToEdit(id);
          advance(null);
        }}
      />
    );
  }
  if (!blank) {
    return (
      <ReportableView source={["first-run", "gym-profile-presets"]} onBack={before}>
        <Screen topInset>
          <Text className="text-center font-display text-title text-text">Set up your first Gym Profile</Text>
          {/* A preset is right as it is for a first Session, and Settings has the rest of it; only a blank one has to be filled in. */}
          <GymProfilePresetPicker onPick={(id) => (id === "blank" ? setBlank(true) : save(presetSettings(id)))} />
        </Screen>
      </ReportableView>
    );
  }
  return (
    <ReportableView source={["first-run", "gym-profile"]} onBack={choosePreset}>
      <GymProfileEditor title="Your Gym Profile" initial={presetSettings("blank")} submitLabel="Save and continue" onSubmit={save} />
    </ReportableView>
  );
}
