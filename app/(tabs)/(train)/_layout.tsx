import { Stack, useRouter } from "expo-router";
import { View } from "react-native";
import { oneLiveSession } from "../../../src/components/liveSession";
import { glassStack, headerActions } from "../../../src/components/navigation";
import { useOpenSettings } from "../../../src/components/ReportBugMenu";
import { HeaderRest } from "../../../src/components/session/RestChip";
import { HeaderButton } from "../../../src/components/ui/HeaderButton";

/** @public Consumed by expo-router. Keeps Train beneath a screen opened by its address. */
export const unstable_settings = { anchor: "index" };

function TrainActions() {
  const router = useRouter();
  const openSettings = useOpenSettings();
  return (
    <View className="flex-row items-center">
      <HeaderButton label="Programs" icon="clipboard-list-outline" onPress={() => router.push("/programs")} />
      <HeaderButton label="Settings" icon="cog-outline" quiet onPress={() => void openSettings()} />
    </View>
  );
}

const trainActions = headerActions(() => <TrainActions />);

function LibraryActions() {
  const router = useRouter();
  return <HeaderButton label="New Custom Exercise" icon="plus" onPress={() => router.push("/exercises/new")} />;
}

const libraryActions = headerActions(() => <LibraryActions />);

const liveRest = headerActions(() => <HeaderRest />);

/** Each route's title, by its file. */
const TITLES = {
  settings: "Settings",
  backup: "Backup and export",
  import: "Import",
  "exercise-mappings": "Exercise Mappings",
  "gym-profiles/index": "Gym Profiles",
  "gym-profiles/[id]": "Gym Profile",
  "exercises/new": "New Custom Exercise",
  "exercises/[id]": "Exercise",
  "exercises/edit/[id]": "Edit Exercise",
  "programs/index": "Programs",
  "programs/new": "New Program",
  "programs/starter": "Starter Program",
  "programs/[id]": "Program",
  "workout-templates/[id]/index": "Workout Template",
  "workout-templates/[id]/add-exercise": "Add Exercise",
  "sessions/start": "Start Session",
  "sessions/[id]/report": "Session Report",
  "history/[id]": "Edit Session",
  "history/compare/[id]": "Compare Sessions",
};

/** The screens opened over the live Session, whose rest runs on in their header. */
const LIVE_TITLES = {
  "sessions/[id]/add-exercise": "Add Exercise",
  "sessions/[id]/add-cardio": "Add cardio",
  "sessions/[id]/edit-cardio": "Edit cardio",
  "sessions/[id]/swap": "Swap Exercise",
};

/** @public Consumed by expo-router. */
export default function TrainLayout() {
  return (
    <Stack {...glassStack} UNSTABLE_router={oneLiveSession}>
      <Stack.Screen name="index" options={{ title: "Train", headerRight: trainActions }} />
      {/* It fills the screen and comes up over it, as a player does; Report a bug is in its own menu. */}
      <Stack.Screen name="sessions/[id]/index" options={{ title: "Session", headerShown: false, animation: "slide_from_bottom" }} />
      <Stack.Screen name="exercises/index" options={{ title: "Exercises", headerRight: libraryActions }} />
      {Object.entries(TITLES).map(([name, title]) => (
        <Stack.Screen key={name} name={name} options={{ title }} />
      ))}
      {Object.entries(LIVE_TITLES).map(([name, title]) => (
        <Stack.Screen key={name} name={name} options={{ title, headerRight: liveRest }} />
      ))}
    </Stack>
  );
}
