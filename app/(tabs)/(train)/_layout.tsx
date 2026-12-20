import { Stack, useRouter } from "expo-router";
import { View } from "react-native";
import { stackScreenOptions } from "../../../src/components/navigation";
import { ReportBugMenu } from "../../../src/components/ReportBugMenu";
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

const trainActions = () => <TrainActions />;
const reportBugMenu = () => <ReportBugMenu />;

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
    <Stack screenOptions={stackScreenOptions}>
      <Stack.Screen name="index" options={{ title: "Train", headerRight: trainActions }} />
      {/* The one screen where a bug is met mid-task, so the one with the header's Report a bug. Its title is the Session's. */}
      <Stack.Screen name="sessions/[id]/index" options={{ title: "Session", headerRight: reportBugMenu }} />
      {Object.entries(TITLES).map(([name, title]) => (
        <Stack.Screen key={name} name={name} options={{ title }} />
      ))}
    </Stack>
  );
}
