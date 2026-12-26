import { use, useCallback, useState, type ReactNode } from "react";
import type { TrainingExperience } from "../domain/goal-profile-targets";
import type { GoalProfile } from "../domain/program";
import { useAppData } from "./AppDataProvider";
import { GoalProfileChoice, TrainingExperienceChoice } from "./GoalChoices";
import { ReportableView } from "./ReportableView";
import { StepBefore } from "./stepBefore";
import { Button } from "./ui/Button";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** One onboarding step: a question, its choices, and Continue; without `onContinue` nothing is chosen yet. */
function Step({ question, onContinue, children }: { question: string; onContinue: (() => void) | null; children: ReactNode }) {
  return (
    <Screen
      footer={<Button variant="primary" size="large" label="Continue" disabled={onContinue === null} onPress={() => onContinue?.()} />}
    >
      <SectionHeader variant="title" align="center" title={question} />
      {children}
    </Screen>
  );
}

function GoalProfileStep({ initial, onDone }: { initial: GoalProfile | null; onDone: (goal: GoalProfile) => void }) {
  const [selected, setSelected] = useState(initial);
  return (
    <Step question="What is your Goal Profile?" onContinue={selected && (() => onDone(selected))}>
      <GoalProfileChoice selected={selected} onChoose={setSelected} />
    </Step>
  );
}

function TrainingExperienceStep({
  initial,
  onDone,
}: {
  initial: TrainingExperience | null;
  onDone: (experience: TrainingExperience) => void;
}) {
  const [selected, setSelected] = useState(initial);
  return (
    <Step question="What is your Training Experience?" onContinue={selected && (() => onDone(selected))}>
      <TrainingExperienceChoice selected={selected} onChoose={setSelected} />
    </Step>
  );
}

/** The first-run Goal Profile and Training Experience steps; each choice is saved on Continue, and shown as made on the way back. */
export function GoalProfileGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  const [goal, setGoal] = useState(() => api.getGoalProfile());
  const [experience, setExperience] = useState(() => api.getTrainingExperience());
  const before = use(StepBefore);
  const askGoal = useCallback(() => setGoal(null), []);
  const askExperience = useCallback(() => setExperience(null), []);

  if (goal === null) {
    return (
      <ReportableView source={["first-run", "goal-profile"]} onBack={before}>
        <GoalProfileStep
          initial={api.getGoalProfile()}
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
      <ReportableView source={["first-run", "training-experience"]} onBack={askGoal}>
        <TrainingExperienceStep
          initial={api.getTrainingExperience()}
          onDone={(chosen) => {
            api.setTrainingExperience(chosen);
            setExperience(chosen);
          }}
        />
      </ReportableView>
    );
  }
  return <StepBefore value={askExperience}>{children}</StepBefore>;
}
