import { useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../../src/components/AppDataProvider";
import { HistorySessionScreen } from "../../../../src/components/HistorySessionScreen";
import { EmptyState } from "../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function HistorySessionRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!useAppData().getSession(id))
    return (
      <Screen>
        <EmptyState title="Session not found." />
      </Screen>
    );
  return <HistorySessionScreen sessionId={id} />;
}
