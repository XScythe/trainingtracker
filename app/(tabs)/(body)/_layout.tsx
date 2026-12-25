import { Stack } from "expo-router";
import { glassStack } from "../../../src/components/navigation";

/** @public Consumed by expo-router. */
export const unstable_settings = { anchor: "body-weight" };

/** @public Consumed by expo-router. */
export default function BodyLayout() {
  return (
    <Stack {...glassStack}>
      <Stack.Screen name="body-weight" options={{ title: "Body" }} />
      <Stack.Screen name="weigh-ins/new" options={{ title: "Record Weigh-in" }} />
      <Stack.Screen name="weigh-ins/[id]" options={{ title: "Weigh-in" }} />
    </Stack>
  );
}
