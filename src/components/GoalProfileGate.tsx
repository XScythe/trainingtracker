import { useState, type ReactNode } from "react";
import { Text } from "react-native";
import type { TrainingExperience } from "../domain/goal-profile-targets";
import type { GoalProfile } from "../domain/program";
import { useAppData } from "./AppDataProvider";
import { GoalProfileChoice, TrainingExperienceChoice } from "./GoalChoices";
import { ReportableView } from "./ReportableView";
import { Button } from "./ui/Button";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** One onboarding step: a question, its choices, and Continue; without `onContinue` nothing is chosen yet. */
function Step({
  question,
  explanation,
  onContinue,
  children,
}: {
  question: string;
  explanation: string;
  onContinue: (() => void) | null;
  children: ReactNode;
}) {
  return (
    <Screen
      footer={<Button variant="primary" size="large" label="Continue" disabled={onContinue === null} onPress={() => onContinue?.()} />}
    >
      <SectionHeader variant="title" align="center" title={question} />
      <Text className="text-center font-body text-body text-text-muted">{explanation}</Text>
      {children}
    </Screen>
  );
}

function GoalProfileStep({ onDone }: { onDone: (goal: GoalProfile) => void }) {
  const [selected, setSelected] = useState<GoalProfile | null>(null);
  return (
    <Step
      question="What is your Goal Profile?"
      explanation="Your targets follow it. You can change it later in Settings."
      onContinue={selected && (() => onDone(selected))}
    >
      <GoalProfileChoice selected={selected} onChoose={setSelected} />
    </Step>
  );
}

function TrainingExperienceStep({ onDone }: { onDone: (experience: TrainingExperience) => void }) {
  const [selected, setSelected] = useState<TrainingExperience | null>(null);
  return (
    <Step
      question="What is your Training Experience?"
      explanation="It scales your targets. You can change it later in Settings."
      onContinue={selected && (() => onDone(selected))}
    >
      <TrainingExperienceChoice selected={selected} onChoose={setSelected} />
    </Step>
  );
}

/** The first-run Goal Profile and Training Experience steps; each choice is saved on Continue. */
export function GoalProfileGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  const [goal, setGoal] = useState(() => api.getGoalProfile());
  const [experience, setExperience] = useState(() => api.getTrainingExperience());

  if (goal === null) {
    return (
      <ReportableView source={["first-run", "goal-profile"]}>
        <GoalProfileStep
          onDone={(chosen) => {
            api.setGoalProfile(chosen);
            setGoal(chosen);
          }}
        />
      </ReportableView>
    );
  }
  if (experience === null) {
    return (
      <ReportableView source={["first-run", "training-experience"]}>
        <TrainingExperienceStep
          onDone={(chosen) => {
            api.setTrainingExperience(chosen);
            setExperience(chosen);
          }}
        />
      </ReportableView>
    );
  }
  return <>{children}</>;
}
