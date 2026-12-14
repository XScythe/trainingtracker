import { Text, View } from "react-native";
import { TRAINING_EXPERIENCES, type TrainingExperience } from "../domain/goal-profile-targets";
import { GOAL_PROFILES, type GoalProfile } from "../domain/program";
import { Chip } from "./ui/Chip";

/** What each Training Experience means; the boundaries are the approved targets document's. */
const EXPERIENCE: Record<TrainingExperience, { label: string; meaning: string }> = {
  beginner: { label: "Beginner", meaning: "Under about 1 year of consistent training" },
  intermediate: { label: "Intermediate", meaning: "About 1 to 3 years" },
  advanced: { label: "Advanced", meaning: "More than about 3 years" },
};

/** One of the five Goal Profiles; `selected` is null while none is chosen. */
export function GoalProfileChoice({ selected, onChoose }: { selected: GoalProfile | null; onChoose: (goal: GoalProfile) => void }) {
  return (
    <View accessibilityRole="radiogroup" className="gap-2">
      {GOAL_PROFILES.map((goal) => (
        <Chip key={goal} label={goal} selected={goal === selected} onPress={() => onChoose(goal)} />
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
    <View accessibilityRole="radiogroup" className="gap-3">
      {TRAINING_EXPERIENCES.map((experience) => (
        <View key={experience} className="gap-1">
          <Chip label={EXPERIENCE[experience].label} selected={experience === selected} onPress={() => onChoose(experience)} />
          <Text className="text-center font-body text-caption text-text-muted">{EXPERIENCE[experience].meaning}</Text>
        </View>
      ))}
    </View>
  );
}
