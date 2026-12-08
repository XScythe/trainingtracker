import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { hardSetCount } from "../domain/session-report";
import { useAppData } from "./AppDataProvider";
import { formatSessionDate } from "./sessionFormat";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";

/** Every finished Session, newest first. */
export function HistoryScreen() {
  const api = useAppData();
  const router = useRouter();
  const [sessions, setSessions] = useState(() => api.listSessions());
  useFocusEffect(useCallback(() => setSessions(api.listSessions()), [api]));

  return (
    <Screen>
      {sessions.length === 0 && <EmptyState icon="history" title="No Sessions yet." />}
      {sessions.map((session) => {
        const date = formatSessionDate(session.startedAt);
        const hardSets = session.exercises.reduce((n, e) => n + hardSetCount(e.setLogs), 0);
        return (
          <Card key={session.id}>
            <ListRow
              testID="history-session"
              title={session.title}
              subtitle={`${date} · ${hardSets} Hard ${hardSets === 1 ? "Set" : "Sets"}`}
              accessibilityLabel={`Open ${session.title} ${date}`}
              onPress={() => router.push({ pathname: "/history/[id]", params: { id: session.id } })}
            />
          </Card>
        );
      })}
    </Screen>
  );
}
