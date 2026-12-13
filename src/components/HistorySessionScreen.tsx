import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { SessionExercise } from "../data/sessions";
import { comparableSessions } from "../domain/session-report";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { SetLogForm, setLogText } from "./SetLogForm";
import { Button } from "./ui/Button";
import { cardioLogText, formatDuration, formatSessionDate } from "./sessionFormat";

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

/** A past Session's Set Logs, each editable or deletable, and its Cardio Logs, with the Session Report and deleting the whole Session. */
export function HistorySessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  // Which other Sessions exist cannot change from here, so history is read once.
  const [comparable] = useState(() => comparableSessions(session, api.listSessions()).length > 0);
  const [editing, setEditing] = useState<string | null>(null);
  // Deleting a Session removes its logs for good, so it asks first.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const refresh = () => setSession(api.getSession(sessionId)!);
  const setCount = session.exercises.reduce((n, e) => n + e.setLogs.length, 0);
  const cardioCount = session.cardioLogs.length;
  const logCounts = [counted(setCount, "Set Log"), ...(cardioCount > 0 ? [counted(cardioCount, "Cardio Log")] : [])].join(" and ");

  return (
    <ScrollView className="flex-1 bg-bg px-4 pt-2" keyboardShouldPersistTaps="handled">
      <Text className="text-xl font-bold text-text">{session.title}</Text>
      <Text className="text-text-muted">
        {formatSessionDate(session.startedAt)}
        {session.endedAt !== null && ` · ${formatDuration(session.endedAt - session.startedAt)}`}
      </Text>
      <View className="flex-row py-2">
        <Action label="Session Report" onPress={() => router.push({ pathname: "/sessions/[id]/report", params: { id: sessionId } })} />
      </View>
      {comparable && (
        <Button
          label="Compare"
          name={session.title}
          icon="compare-horizontal"
          onPress={() => router.push({ pathname: "/history/compare/[id]", params: { id: sessionId } })}
        />
      )}
      {session.exercises.map((exercise) => {
        const name = nameOf(exercise);
        return (
          <View key={exercise.id} className="border-b border-border py-3">
            <Text testID="history-exercise-name" className="text-base font-bold text-text">
              {name}
            </Text>
            {exercise.setLogs.length === 0 && <Text className="text-text-muted">No Set Logs.</Text>}
            {exercise.setLogs.map((log, i) =>
              editing === log.id ? (
                <SetLogForm
                  key={log.id}
                  name={`set ${i + 1} ${name}`}
                  loadType={exercise.loadType}
                  measure={exercise.measure}
                  unit={unit}
                  unilateral={exercise.unilateral}
                  initial={log}
                  onSave={(entry) => {
                    api.updateSetLog(log.id, entry);
                    setEditing(null);
                    refresh();
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <View key={log.id} className="flex-row flex-wrap items-center">
                  <Text testID="set-log" className="mr-4 text-base text-text">
                    {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
                  </Text>
                  <Action label="Edit" name={`set ${i + 1} ${name}`} onPress={() => setEditing(log.id)} />
                  <Action
                    label="Delete"
                    name={`set ${i + 1} ${name}`}
                    onPress={() => {
                      api.deleteSetLog(log.id);
                      refresh();
                    }}
                  />
                </View>
              ),
            )}
          </View>
        );
      })}
      {session.cardioLogs.length > 0 && (
        <View className="border-b border-border py-3">
          <Text className="text-base font-bold text-text">Cardio Logs</Text>
          {session.cardioLogs.map((log) => (
            <Text key={log.id} testID="cardio-log" className="text-base text-text">
              {cardioLogText(log, unit)}
            </Text>
          ))}
        </View>
      )}
      <View className="py-4">
        {confirmingDelete ? (
          <>
            <Text className="text-danger">{`Delete ${session.title} and its ${logCounts}? This cannot be undone.`}</Text>
            <View className="mt-2 flex-row">
              <Action
                label="Delete Session"
                name={session.title}
                onPress={() => {
                  api.deleteSession(sessionId);
                  router.back();
                }}
              />
              <Action label="Keep" name={session.title} onPress={() => setConfirmingDelete(false)} />
            </View>
          </>
        ) : (
          <Action label="Delete Session" onPress={() => setConfirmingDelete(true)} />
        )}
      </View>
    </ScrollView>
  );
}
