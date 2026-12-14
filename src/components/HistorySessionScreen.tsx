import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import type { SessionExercise, SetLog } from "../data/sessions";
import { comparableSessions } from "../domain/session-report";
import { useAppData } from "./AppDataProvider";
import { SaveSetLogButton, SetLogForm, setLogText, type SetDraft, type SetLogEdit } from "./SetLogForm";
import { cardioLogText, formatDuration, formatDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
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
  // Which other Sessions exist cannot change from here, so history is read once.
  const [comparable] = useState(() => comparableSessions(session, api.listSessions()).length > 0);
  // The Set Log being edited and what has been typed into it, held here as its fields and its Save are drawn apart.
  const [editing, setEditing] = useState<{ id: string; typed: Partial<SetDraft> } | null>(null);
  // Deleting a Session removes its logs for good, so it asks first.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const refresh = () => setSession(api.getSession(sessionId)!);
  const setCount = session.exercises.reduce((n, e) => n + e.setLogs.length, 0);
  const cardioCount = session.cardioLogs.length;
  const logCounts = [counted(setCount, "Set Log"), ...(cardioCount > 0 ? [counted(cardioCount, "Cardio Log")] : [])].join(" and ");

  const editOf = (exercise: SessionExercise, log: SetLog, i: number): SetLogEdit => ({
    name: `set ${i + 1} ${nameOf(exercise)}`,
    loadType: exercise.loadType,
    measure: exercise.measure,
    unit,
    unilateral: exercise.unilateral,
    initial: log,
    typed: editing?.typed ?? {},
  });
  const edited = session.exercises
    .flatMap((exercise) => exercise.setLogs.map((log, i) => ({ exercise, log, i })))
    .find(({ log }) => log.id === editing?.id);
  const save = edited && (
    <SaveSetLogButton
      key={edited.log.id}
      {...editOf(edited.exercise, edited.log, edited.i)}
      onSave={(entry) => {
        api.updateSetLog(edited.log.id, entry);
        setEditing(null);
        refresh();
      }}
    />
  );

  return (
    <Screen footer={save}>
      <View>
        <SectionHeader variant="title" title={session.title} />
        <Text className="font-body text-caption text-text-muted">
          {formatDate(session.startedAt)}
          {session.endedAt !== null && ` · ${formatDuration(session.endedAt - session.startedAt)}`}
        </Text>
      </View>
      <Button label="Session Report" onPress={() => router.push({ pathname: "/sessions/[id]/report", params: { id: sessionId } })} />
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
          <Card key={exercise.id}>
            <SectionHeader testID="history-exercise-name" title={name} />
            {exercise.setLogs.length === 0 && <EmptyState title="No Set Logs." />}
            {exercise.setLogs.map((log, i) =>
              editing?.id === log.id ? (
                <SetLogForm
                  key={log.id}
                  {...editOf(exercise, log, i)}
                  onType={(changes) => setEditing((before) => ({ id: log.id, typed: { ...before?.typed, ...changes } }))}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <View key={log.id} className="flex-row flex-wrap items-center gap-2">
                  <Text testID="set-log" className="grow font-strong text-body text-text">
                    {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
                  </Text>
                  <Button label="Edit" name={`set ${i + 1} ${name}`} onPress={() => setEditing({ id: log.id, typed: {} })} />
                  <Button
                    variant="danger"
                    label="Delete"
                    name={`set ${i + 1} ${name}`}
                    onPress={() => {
                      api.deleteSetLog(log.id);
                      refresh();
                    }}
                  />
                  {log.note && <Text className="basis-full font-body text-caption text-text-muted">{log.note}</Text>}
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
