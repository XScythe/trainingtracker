import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import type { SessionExercise } from "../data/sessions";
import { useAppData } from "./AppDataProvider";
import { SetLogForm, setLogText } from "./SetLogForm";
import { cardioLogText, formatDuration, formatSessionDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

/** A past Session's Set Logs, each editable or deletable, and its Cardio Logs, with the Session Report and deleting the whole Session. */
export function HistorySessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  const [editing, setEditing] = useState<string | null>(null);
  // Deleting a Session removes its logs for good, so it asks first.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const refresh = () => setSession(api.getSession(sessionId)!);
  const setCount = session.exercises.reduce((n, e) => n + e.setLogs.length, 0);
  const cardioCount = session.cardioLogs.length;
  const logCounts = [counted(setCount, "Set Log"), ...(cardioCount > 0 ? [counted(cardioCount, "Cardio Log")] : [])].join(" and ");

  return (
    <Screen>
      <View>
        <SectionHeader title={session.title} />
        <Text className="font-body text-caption text-text-muted">
          {formatSessionDate(session.startedAt)}
          {session.endedAt !== null && ` · ${formatDuration(session.endedAt - session.startedAt)}`}
        </Text>
      </View>
      <Button label="Session Report" onPress={() => router.push({ pathname: "/sessions/[id]/report", params: { id: sessionId } })} />
      {session.exercises.map((exercise) => {
        const name = nameOf(exercise);
        return (
          <Card key={exercise.id}>
            <SectionHeader testID="history-exercise-name" title={name} />
            {exercise.setLogs.length === 0 && <Text className="font-body text-body text-text-muted">No Set Logs.</Text>}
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
                <View key={log.id} className="flex-row flex-wrap items-center gap-2">
                  <Text testID="set-log" className="grow font-strong text-body text-text">
                    {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
                  </Text>
                  <Button label="Edit" name={`set ${i + 1} ${name}`} onPress={() => setEditing(log.id)} />
                  <Button
                    variant="danger"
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
          </Card>
        );
      })}
      {session.cardioLogs.length > 0 && (
        <Card>
          <SectionHeader title="Cardio Logs" />
          {session.cardioLogs.map((log) => (
            <Text key={log.id} testID="cardio-log" className="font-body text-body text-text">
              {cardioLogText(log, unit)}
            </Text>
          ))}
        </Card>
      )}
      {confirmingDelete ? (
        <View className="gap-2">
          <Text className="font-body text-body text-danger">{`Delete ${session.title} and its ${logCounts}? This cannot be undone.`}</Text>
          <Button
            variant="danger"
            label="Delete Session"
            name={session.title}
            onPress={() => {
              api.deleteSession(sessionId);
              router.back();
            }}
          />
          <Button label="Keep" name={session.title} onPress={() => setConfirmingDelete(false)} />
        </View>
      ) : (
        <Button variant="danger" label="Delete Session" onPress={() => setConfirmingDelete(true)} />
      )}
    </Screen>
  );
}
