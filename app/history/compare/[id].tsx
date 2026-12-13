import { Stack, useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../src/components/AppDataProvider";
import { SessionComparisonScreen } from "../../../src/components/SessionComparisonScreen";
import { EmptyState } from "../../../src/components/ui/EmptyState";
import { Screen } from "../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function HistoryCompareRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useAppData().getSession(id);
  return (
    <>
      <Stack.Screen options={{ title: "Compare Sessions" }} />
      {found ? (
        <SessionComparisonScreen sessionId={id} />
      ) : (
        <Screen>
          <EmptyState title="Session not found" />
        </Screen>
      )}
    </>
  );
}
