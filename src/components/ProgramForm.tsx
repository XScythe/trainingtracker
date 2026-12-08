import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { ProgramSettings } from "../data/api";
import { GOAL_PROFILES } from "../domain/program";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { TextField } from "./ui/TextField";

/**
 * A Program's name and Goal Profile, chosen from the five. The screen places the fields and the submit button, so that
 * where creating a Program is its primary action the button can sit in the footer.
 */
export function ProgramForm({
  initial,
  submitLabel,
  submitVariant,
  onSubmit,
  children,
}: {
  initial: ProgramSettings;
  submitLabel: string;
  submitVariant?: "primary";
  onSubmit: (settings: ProgramSettings) => void;
  children: (fields: ReactNode, submit: ReactNode) => ReactNode;
}) {
  const [name, setName] = useState(initial.name);
  const [goalProfile, setGoalProfile] = useState(initial.goalProfile);
  return children(
    <View className="gap-2">
      <TextField label="Program name" value={name} onChangeText={setName} placeholder="e.g. Upper Lower" />
      <Text className="font-body text-caption text-text-muted">Goal Profile</Text>
      <View className="flex-row flex-wrap gap-2">
        {GOAL_PROFILES.map((goal) => (
          <Chip key={goal} label={goal} selected={goal === goalProfile} onPress={() => setGoalProfile(goal)} />
        ))}
      </View>
    </View>,
    <Button variant={submitVariant} label={submitLabel} disabled={name.trim() === ""} onPress={() => onSubmit({ name, goalProfile })} />,
  );
}
