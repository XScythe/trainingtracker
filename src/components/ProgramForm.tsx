import { useState, type ReactNode } from "react";
import { View } from "react-native";
import type { ProgramSettings } from "../data/api";
import { GoalProfileRow } from "./GoalProfileRow";
import { Button } from "./ui/Button";
import { TextField } from "./ui/TextField";

/**
 * A new Program's name and Goal Profile, which starts as the one given. The screen places the fields and the submit
 * button, its primary action, which goes in the footer.
 */
export function ProgramForm({
  initial,
  submitLabel,
  onSubmit,
  children,
}: {
  initial: ProgramSettings;
  submitLabel: string;
  onSubmit: (settings: ProgramSettings) => void;
  children: (fields: ReactNode, submit: ReactNode) => ReactNode;
}) {
  const [name, setName] = useState(initial.name);
  const [goalProfile, setGoalProfile] = useState(initial.goalProfile);
  return children(
    <View className="gap-2">
      <TextField label="Program name" value={name} onChangeText={setName} placeholder="e.g. Upper Lower" />
      <GoalProfileRow value={goalProfile} onChange={setGoalProfile} />
    </View>,
    <Button
      variant="primary"
      shape="card"
      label={submitLabel}
      disabled={name.trim() === ""}
      onPress={() => onSubmit({ name, goalProfile })}
    />,
  );
}
