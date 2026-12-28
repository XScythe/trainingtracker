import { View } from "react-native";
import { TRAINING_EXPERIENCES, type TrainingExperience } from "../domain/goal-profile-targets";
import { GOAL_PROFILES, type GoalProfile } from "../domain/program";
import { ChoiceRow } from "./ui/ChoiceRow";
import type { IconName } from "./ui/Icon";

/** What each Goal Profile is after, for who does not know its name. */
const GOALS: Record<GoalProfile, { icon: IconName; meaning: string }> = {
  Strength: { icon: "weight-lifter", meaning: "Lift heavier weights" },
  Hypertrophy: { icon: "arm-flex-outline", meaning: "Build bigger muscles" },
  "Muscular Endurance": { icon: "repeat", meaning: "Do more reps before tiring" },
  "Fat Loss": { icon: "trending-down", meaning: "Lose fat and keep muscle" },
  "General Fitness": { icon: "heart-pulse", meaning: "Some of everything, for health" },
};

/** What each Training Experience means; the boundaries are the approved targets document's. */
const EXPERIENCE: Record<TrainingExperience, { label: string; meaning: string; icon: IconName }> = {
  beginner: { label: "Beginner", meaning: "Under about 1 year of consistent training", icon: "chevron-up" },
  intermediate: { label: "Intermediate", meaning: "About 1 to 3 years", icon: "chevron-double-up" },
  advanced: { label: "Advanced", meaning: "More than about 3 years", icon: "chevron-triple-up" },
};

export const experienceIcon = (experience: TrainingExperience) => EXPERIENCE[experience].icon;
export const experienceLabel = (experience: TrainingExperience) => EXPERIENCE[experience].label;

/** One of the five Goal Profiles; `selected` is null while none is chosen. */
export function GoalProfileChoice({ selected, onChoose }: { selected: GoalProfile | null; onChoose: (goal: GoalProfile) => void }) {
  return (
    <View accessibilityRole="radiogroup" className="gap-2">
      {GOAL_PROFILES.map((goal) => (
        <ChoiceRow
          key={goal}
          icon={GOALS[goal].icon}
          label={goal}
          detail={GOALS[goal].meaning}
          selected={goal === selected}
          onPress={() => onChoose(goal)}
        />
      ))}
    </View>
  );
}

/** One of the three Training Experience levels, each with what it means. */
export function TrainingExperienceChoice({
  selected,
  onChoose,
}: {
  selected: TrainingExperience | null;
  onChoose: (experience: TrainingExperience) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" className="gap-2">
      {TRAINING_EXPERIENCES.map((experience) => (
        <ChoiceRow
          key={experience}
          icon={EXPERIENCE[experience].icon}
          label={EXPERIENCE[experience].label}
          detail={EXPERIENCE[experience].meaning}
          selected={experience === selected}
          onPress={() => onChoose(experience)}
        />
      ))}
    </View>
  );
}
