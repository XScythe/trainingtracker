import { Stack } from "expo-router";
import { AnalyticsScreen } from "../src/components/AnalyticsScreen";

/** @public Consumed by expo-router. */
export default function AnalyticsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Analytics" }} />
      <AnalyticsScreen />
    </>
  );
}
