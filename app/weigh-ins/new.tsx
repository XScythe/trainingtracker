import { Stack } from "expo-router";
import { RecordWeighInScreen } from "../../src/components/RecordWeighInScreen";

/** @public Consumed by expo-router. */
export default function NewWeighInRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Record Weigh-in" }} />
      <RecordWeighInScreen />
    </>
  );
}
