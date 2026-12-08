import { Stack } from "expo-router";
import { BodyWeightScreen } from "../src/components/BodyWeightScreen";

/** @public Consumed by expo-router. */
export default function BodyWeightRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Body weight" }} />
      <BodyWeightScreen />
    </>
  );
}
