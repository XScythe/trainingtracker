import { useRouter } from "expo-router";
import { useState } from "react";
import { useAppData } from "./AppDataProvider";
import { GoalProfileRow } from "./GoalProfileRow";
import { Button } from "./ui/Button";
import { Screen } from "./ui/Screen";
import { TextField } from "./ui/TextField";

/** A new Program's name and Goal Profile, which starts as the user's own. Creating it opens it in this screen's place. */
export function NewProgramScreen() {
  const api = useAppData();
  const router = useRouter();
  const [name, setName] = useState("");
  const [goalProfile, setGoalProfile] = useState(() => api.getGoalProfile() ?? "Hypertrophy");
  const create = () => {
    if (name.trim() === "") return;
    const { id } = api.createProgram({ name, goalProfile });
    router.replace({ pathname: "/programs/[id]", params: { id } });
  };
  return (
    <Screen footer={<Button variant="primary" size="large" label="Create Program" disabled={name.trim() === ""} onPress={create} />}>
      <TextField
        label="Program name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Upper Lower"
        autoFocus
        submitBehavior="submit"
        onSubmitEditing={create}
      />
      <GoalProfileRow value={goalProfile} onChange={setGoalProfile} />
    </Screen>
  );
}
