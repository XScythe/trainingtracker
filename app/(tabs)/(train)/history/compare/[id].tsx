import { useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { SessionComparisonScreen } from "../../../../../src/components/SessionComparisonScreen";
import { EmptyState } from "../../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function HistoryCompareRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useAppData().getSession(id);
  if (!found)
    return (
      <Screen>
        <EmptyState title="Session not found" />
      </Screen>
    );
  return <SessionComparisonScreen sessionId={id} />;
}
