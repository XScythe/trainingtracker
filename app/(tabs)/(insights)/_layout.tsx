import { Stack } from "expo-router";
import { stackScreenOptions } from "../../../src/components/navigation";

/** @public Consumed by expo-router. */
export default function InsightsLayout() {
  return (
    <Stack screenOptions={stackScreenOptions}>
      <Stack.Screen name="analytics" options={{ title: "Insights" }} />
    </Stack>
  );
}
