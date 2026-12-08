import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { hardSetCount } from "../domain/session-report";
import { useAppData } from "./AppDataProvider";
import { formatSessionDate } from "./sessionFormat";

/** Every finished Session, newest first. */
export function HistoryScreen() {
  const api = useAppData();
  const router = useRouter();
  const [sessions, setSessions] = useState(() => api.listSessions());
  useFocusEffect(useCallback(() => setSessions(api.listSessions()), [api]));

  return (
    <ScrollView className="flex-1 bg-bg px-4 pt-2">
      {sessions.length === 0 && <Text className="py-3 text-text-muted">No Sessions yet.</Text>}
      {sessions.map((session) => {
        const date = formatSessionDate(session.startedAt);
        const hardSets = session.exercises.reduce((n, e) => n + hardSetCount(e.setLogs), 0);
        return (
          <Pressable
            key={session.id}
            testID="history-session"
            accessibilityRole="button"
            accessibilityLabel={`Open ${session.title} ${date}`}
            onPress={() => router.push({ pathname: "/history/[id]", params: { id: session.id } })}
            className="border-b border-border py-3"
          >
            <Text className="text-base text-text">{session.title}</Text>
            <Text className="text-sm text-text-muted">{`${date} · ${hardSets} Hard ${hardSets === 1 ? "Set" : "Sets"}`}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
