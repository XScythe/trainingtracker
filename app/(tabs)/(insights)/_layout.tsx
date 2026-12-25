import { Stack } from "expo-router";
import { glassStack } from "../../../src/components/navigation";

/** @public Consumed by expo-router. */
export default function InsightsLayout() {
  return (
    <Stack {...glassStack}>
      <Stack.Screen name="analytics" options={{ title: "Insights" }} />
    </Stack>
  );
}
