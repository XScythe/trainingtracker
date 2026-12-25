import { Stack, useRouter } from "expo-router";
import { View } from "react-native";
import { glassStack, headerActions } from "../../../src/components/navigation";
import { HeaderButton } from "../../../src/components/ui/HeaderButton";

/** @public Consumed by expo-router. Keeps Train beneath a screen opened by its address. */
export const unstable_settings = { anchor: "index" };

function TrainActions() {
  const router = useRouter();
  return (
    <View className="flex-row items-center">
      <HeaderButton label="Programs" onPress={() => router.push("/programs")} />
      <HeaderButton label="Settings" icon="cog-outline" onPress={() => router.push("/settings")} />
    </View>
  );
}

const trainActions = headerActions(() => <TrainActions />);

/** Each route's title, by its file. */
const TITLES = {
  settings: "Settings",
  backup: "Backup and export",
  import: "Import",
  "exercise-mappings": "Exercise Mappings",
  "gym-profiles/index": "Gym Profiles",
  "gym-profiles/[id]": "Gym Profile",
  "exercises/index": "Exercises",
  "exercises/new": "New Custom Exercise",
  "exercises/[id]": "Exercise",
  "exercises/edit/[id]": "Edit Exercise",
  "programs/index": "Programs",
  "programs/[id]": "Program",
  "workout-templates/[id]/index": "Workout Template",
  "workout-templates/[id]/add-exercise": "Add Exercise",
  "sessions/start": "Start Session",
  "sessions/[id]/add-exercise": "Add Exercise",
  "sessions/[id]/add-cardio": "Add cardio",
  "sessions/[id]/swap": "Swap Exercise",
  "sessions/[id]/report": "Session Report",
  "history/[id]": "Edit Session",
  "history/compare/[id]": "Compare Sessions",
};

/** @public Consumed by expo-router. */
export default function TrainLayout() {
  return (
    <Stack {...glassStack}>
      <Stack.Screen name="index" options={{ title: "Train", headerRight: trainActions }} />
      {/* It fills the screen and comes up over it, as a player does; Report a bug is in its own menu. */}
      <Stack.Screen name="sessions/[id]/index" options={{ title: "Session", headerShown: false, animation: "slide_from_bottom" }} />
      {Object.entries(TITLES).map(([name, title]) => (
        <Stack.Screen key={name} name={name} options={{ title }} />
      ))}
    </Stack>
  );
}
