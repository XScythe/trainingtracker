import { Stack } from "expo-router";
import { WeeklyReviewScreen } from "../src/components/WeeklyReviewScreen";

/** @public Consumed by expo-router. */
export default function WeeklyReviewRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Weekly Review" }} />
      <WeeklyReviewScreen />
    </>
  );
}
