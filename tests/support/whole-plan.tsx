import { fireEvent, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import { SessionScreen } from "../../src/components/SessionScreen";

/** The route of a live Session with its whole plan open, as "Whole plan" in the player opens it. */
export function WholePlanRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SessionScreen sessionId={id} />;
}

/** Opens the set table of every Exercise of the plan that shows only its name. */
export const showAllSets = async () => {
  for (const button of screen.queryAllByRole("button", { name: /^Show sets / })) await fireEvent.press(button);
};
