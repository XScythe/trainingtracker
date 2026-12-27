import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { DeletedSetLog, SessionExercise, SetLog } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import type { WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { CardioLogActions } from "./CardioLogActions";
import { SaveSetLogButton, SetLogForm, loadAndAmountText, setLogText, type SetDraft, type SetLogEdit } from "./SetLogForm";
import { ExerciseThumb } from "./ExercisePhoto";
import { LeaveGuard } from "./LeaveGuard";
import { repsLeftText } from "./SetPrescriptionForm";
import { cardioLogText, formatDuration, formatDate, sentence } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { IconHeader } from "./ui/IconHeader";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";
import { useDeletedCardio } from "./useDeletedCardio";
import { UNDO_MS } from "./useUndoableDelete";

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

/** What a set was beside its load and amount; that it was a working set, as nearly all are, goes without saying. */
const aboutSet = ({ side, setType, rir }: SetLog) =>
  sentence(
    [side, setType === "working" ? null : setType, rir === null ? null : repsLeftText(rir)].filter((part) => part !== null).join(" · "),
  );

/** The load and the amount, on one line beside the buttons: after a load "× 8" is reps without saying so. */
const numbersText = (log: SetLog, loadType: LoadType, unit: WeightUnit) => {
  const text = loadAndAmountText(log, loadType, unit);
  return log.loadKg === null ? text : text.replace(/ reps$/, "");
};

const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

/** A past Session's Set Logs, each editable or deletable, and its Cardio Logs, the same, with deleting the whole Session. */
export function HistorySessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  // The Set Log being edited and what has been typed into it, held here as its fields and its Save are drawn apart.
  const [editing, setEditing] = useState<{ id: string; typed: Partial<SetDraft> } | null>(null);
  // The Set Log deleted last, while it can still be brought back.
  const [deleted, setDeleted] = useState<DeletedSetLog | null>(null);
  useEffect(() => {
    if (!deleted) return undefined;
    const id = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [deleted]);
  // Deleting a Session removes its logs for good, so it asks first.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const typing = editing !== null && Object.keys(editing.typed).length > 0;
  // Deleting the Session leaves nothing to keep.
  const leaving = useRef(false);
  const refresh = useCallback(() => {
    // Gone, once deleted, while the screen is on its way out.
    const now = api.getSession(sessionId);
    if (now) setSession(now);
  }, [api, sessionId]);
  // A Cardio Log is changed on a screen of its own.
  useFocusEffect(refresh);
  const deletedCardio = useDeletedCardio(refresh);
  const setCount = session.exercises.reduce((n, e) => n + e.setLogs.length, 0);
  const cardioCount = session.cardioLogs.length;
  const logCounts = [counted(setCount, "Set Log"), ...(cardioCount > 0 ? [counted(cardioCount, "Cardio Log")] : [])].join(" and ");

  const editOf = (exercise: SessionExercise, log: SetLog, i: number): SetLogEdit => ({
    name: `set ${i + 1} ${nameOf(exercise)}`,
    loadType: exercise.loadType,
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

  const undo = deleted && (
    <Snackbar
      message="Set deleted"
      actionLabel="Undo"
      onAction={() => {
        api.restoreSetLog(deleted);
        setDeleted(null);
        refresh();
      }}
    />
  );

  return (
    <Screen
      footer={
        (undo || deletedCardio.snackbar || save) && (
          <>
            {undo}
            {deletedCardio.snackbar}
            {save}
          </>
        )
      }
    >
      <LeaveGuard unsaved={typing} saved={leaving} />
      <View>
        <SectionHeader variant="title" title={session.title} />
        <Text className="font-body text-caption text-text-muted">
          {formatDate(session.startedAt)}
          {session.endedAt !== null && ` · ${formatDuration(session.endedAt - session.startedAt)}`}
        </Text>
      </View>
      {session.exercises.map((exercise) => {
        const name = nameOf(exercise);
        return (
          <Card key={exercise.id}>
            <View className="flex-row items-center gap-3">
              <ExerciseThumb exerciseId={exercise.exerciseId} size="small" />
              <View className="flex-1">
                <SectionHeader testID="history-exercise-name" title={name} />
              </View>
            </View>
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
                  <View
                    testID="set-log"
                    accessible
                    accessibilityLabel={`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
                    className="flex-1 flex-row items-center gap-3"
                  >
                    <Text style={{ fontVariant: ["tabular-nums"] }} className="min-w-4 font-strong text-caption text-text-muted">
                      {i + 1}
                    </Text>
                    <View className="flex-1">
                      <Text style={{ fontVariant: ["tabular-nums"] }} className="font-display text-row text-text">
                        {numbersText(log, exercise.loadType, unit)}
                      </Text>
                      {aboutSet(log) !== "" && <Text className="font-body text-caption text-text-muted">{aboutSet(log)}</Text>}
                    </View>
                  </View>
                  <RoundButton
                    look="plain"
                    icon="pencil-outline"
                    accessibilityLabel={`Edit set ${i + 1} ${name}`}
                    // One at a time: what is typed into another would be lost.
                    disabled={typing}
                    onPress={() => setEditing({ id: log.id, typed: {} })}
                  />
                  <RoundButton
                    look="danger"
                    icon="trash-can-outline"
                    accessibilityLabel={`Delete set ${i + 1} ${name}`}
                    onPress={() => {
                      setDeleted(api.deleteSetLog(log.id));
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
          <IconHeader icon="heart-pulse" title="Cardio Logs" />
          {session.cardioLogs.map((log) => (
            <View key={log.id} className="flex-row items-center gap-2">
              <Text testID="cardio-log" className="flex-1 font-body text-body text-text">
                {cardioLogText(log, unit)}
              </Text>
              <CardioLogActions sessionId={sessionId} log={log} onDelete={deletedCardio.remove} />
            </View>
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
              leaving.current = true;
              api.deleteSession(sessionId);
              // Its Session Report, which this was opened from, is gone with it.
              router.dismissTo("/");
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
