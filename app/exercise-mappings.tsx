import { Stack } from "expo-router";
import { ExerciseMappingsScreen } from "../src/components/ExerciseMappingsScreen";

/** @public Consumed by expo-router. */
export default function ExerciseMappingsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Exercise Mappings" }} />
      <ExerciseMappingsScreen />
    </>
  );
}
