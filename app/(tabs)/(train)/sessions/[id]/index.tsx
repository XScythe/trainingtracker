import { Stack, useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { LiveSession } from "../../../../../src/components/session/LiveSession";
import { EmptyState } from "../../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function SessionRoute() {
  const { id, from, view } = useLocalSearchParams<{ id: string; from?: string; view?: string }>();
  const session = useAppData().getSession(id);
  if (!session)
    return (
      <>
        <Stack.Screen options={{ headerShown: true }} />
        <Screen>
          <EmptyState title="Session not found." />
        </Screen>
      </>
    );
  return <LiveSession sessionId={id} from={from} view={view} />;
}
