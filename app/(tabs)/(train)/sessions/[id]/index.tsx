import { Stack, useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { SessionScreen } from "../../../../../src/components/SessionScreen";
import { EmptyState } from "../../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function SessionRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useAppData().getSession(id);
  if (!session)
    return (
      <Screen>
        <EmptyState title="Session not found." />
      </Screen>
    );
  return (
    <>
      <Stack.Screen options={{ title: session.title }} />
      <SessionScreen sessionId={id} />
    </>
  );
}
