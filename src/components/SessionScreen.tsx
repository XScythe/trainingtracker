import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { PreviousPerformance, SessionExercise, SetLogEntry } from "../data/sessions";
import { IDLE_REST_TIMER } from "../domain/rest-timer";
import { expectedExercise } from "../domain/set-sequence";
import type { ProgressionSuggestion } from "../domain/progression";
import { moveBlock, moveWithinSuperset, restAppliesAfter, slotBlocks } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { ExerciseSets, NotPerformedExercise } from "./session/ExerciseSets";
import { RestBar } from "./session/RestBar";
import { LogSet } from "./session/SetRow";
import { useRestTimer } from "./session/useRestTimer";
import { EMPTY_DRAFT, type SetDraft } from "./SetLogForm";
import { cardioLogText, exerciseNameOf } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/**
 * What history says of a Session Exercise. Derived when the Exercise appears, never stored. Past Sessions are edited from History,
 * which this screen is not beneath, so it appears again, and derives again, after any such edit.
 */
function FromHistory({
  sessionExerciseId,
  children,
}: {
  sessionExerciseId: string;
  children: (history: { previous: PreviousPerformance | null; suggestion: ProgressionSuggestion | null }) => ReactNode;
}) {
  const api = useAppData();
  const [history] = useState(() => ({
    previous: api.getPreviousPerformance(sessionExerciseId),
    suggestion: api.getProgressionSuggestion(sessionExerciseId),
  }));
  return children(history);
}

/**
 * The live Session: its Exercises in order, Supersets grouped, each with its Set Logs and the entry for
 * the next set. The Rest Timer and the button that logs a set sit at the bottom. The button records on the Exercise
 * the next set is expected on, so each prescribed set is one tap; choosing another, or changing its entry, takes the
 * button there for one set. Every Set Log is saved the moment it is recorded; finishing stamps the end time.
 */
export function SessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  const refresh = () => setSession(api.getSession(sessionId)!);
  const rest = useRestTimer(sessionId);
  // Each Exercise's next-set entry, by Session Exercise, so it outlives the card being drawn somewhere else.
  const [drafts, setDrafts] = useState<Record<string, SetDraft>>({});
  // Bodyweight and assisted sets are measured with the body weight of the Session's day, as in its Session Report.
  const [bodyWeightKg, setBodyWeightKg] = useState(() => api.getBodyWeightKg(session.startedAt));
  // The Exercise picker is its own screen; coming back from it shows the Exercise it added. A Weigh-in recorded meanwhile counts.
  useFocusEffect(
    useCallback(() => {
      const current = api.getSession(sessionId)!;
      setSession(current);
      setBodyWeightKg(api.getBodyWeightKg(current.startedAt));
    }, [api, sessionId]),
  );

  const profile = api.getActiveGymProfile();
  const unfinished = session.endedAt === null;
  // Skipped and swapped-out Exercises are shown apart, so Supersets and rest follow the Exercises still to do.
  const active = session.exercises.filter((e) => e.status === "active");
  const notPerformed = session.exercises.filter((e) => e.status !== "active");
  const reorder = (orderedIds: string[]) => {
    api.reorderSessionExercises(sessionId, orderedIds);
    refresh();
  };

  // The user's override of the expected sequence, until the next Set Log.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const expected = expectedExercise(active);
  const current = active.find((e) => e.id === chosenId) ?? expected;
  const draftOf = (id: string) => (changes: Partial<SetDraft>) =>
    setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? EMPTY_DRAFT), ...changes } }));
  const record = (exercise: SessionExercise) => (entry: SetLogEntry) => {
    setChosenId(null);
    api.recordSetLog(exercise.id, entry);
    refresh();
    rest.afterSet(exercise, active);
  };

  const moveSuperset = (slotId: string, by: -1 | 1) => {
    const order = moveBlock(active, slotId, by);
    if (order !== null) reorder(order);
  };

  const card = (exercise: SessionExercise) => {
    // In a Superset, Move up and Move down reorder within it; a single Exercise moves past whole blocks.
    const inSuperset = slotBlocks(active).some((b) => b.kind === "superset" && b.slots.some((e) => e.id === exercise.id));
    return (
      <FromHistory key={exercise.id} sessionExerciseId={exercise.id}>
        {(history) => (
          <ExerciseSets
            exercise={exercise}
            details={api.getExercise(exercise.exerciseId)}
            previous={history.previous}
            suggestion={history.suggestion}
            profile={profile}
            unit={unit}
            bodyWeightKg={bodyWeightKg}
            showRest={restAppliesAfter(active, exercise.id)}
            choice={active.length > 1 || !expected ? { current: exercise.id === current?.id } : null}
            draft={drafts[exercise.id]}
            onDraft={draftOf(exercise.id)}
            onUse={() => setChosenId(exercise.id)}
            onRecord={record(exercise)}
            changes={
              unfinished
                ? {
                    onSwap: () =>
                      router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: exercise.id } }),
                    onSkip: () => {
                      api.skipSessionExercise(exercise.id);
                      refresh();
                    },
                    moveTo: (by) => (inSuperset ? moveWithinSuperset(active, exercise.id, by) : moveBlock(active, exercise.id, by)),
                    onMove: reorder,
                  }
                : null
            }
          />
        )}
      </FromHistory>
    );
  };

  // A finished Session shows no rest.
  const timer = unfinished ? rest.timer : IDLE_REST_TIMER;
  const footer = (current || timer.status !== "idle") && (
    <>
      <RestBar
        timer={timer}
        now={rest.now}
        alertMayBeLate={rest.alertMayBeLate}
        onAllowExactAlarms={rest.allowExactAlarms}
        onAdjust={rest.adjust}
        onSkip={rest.skip}
      >
        {current && (
          <Text testID="log-set-target" numberOfLines={1} className="text-center font-body text-caption text-text-muted">
            {`${exerciseNameOf(current)} · set ${current.setLogs.length + 1}`}
          </Text>
        )}
      </RestBar>
      {current && (
        <FromHistory key={current.id} sessionExerciseId={current.id}>
          {({ suggestion }) => (
            <LogSet
              exercise={current}
              suggestion={suggestion}
              unit={unit}
              draft={drafts[current.id]}
              onDraft={draftOf(current.id)}
              onRecord={record(current)}
            />
          )}
        </FromHistory>
      )}
    </>
  );

  return (
    // The footer's Rest Timer, set target and record button would leave no room above the keyboard for the set typed.
    <Screen footer={footer} keyboardCoversFooter>
      <SectionHeader variant="title" title={session.title} />
      {active.length === 0 && notPerformed.length === 0 && <EmptyState icon="dumbbell" title="No Exercises yet." />}
      {slotBlocks(active).map((block) =>
        block.kind === "slot" ? (
          card(block.slot)
        ) : (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${block.slots.map(exerciseNameOf).join(" + ")}`}
            className="gap-2 border-l-4 border-text-muted pl-3"
          >
            <SectionHeader title="Superset" />
            {block.slots.map(card)}
            {unfinished && (
              <View className="flex-row flex-wrap gap-2">
                <Button
                  label="Move Superset up"
                  name={block.slots.map(exerciseNameOf).join(" + ")}
                  disabled={moveBlock(active, block.slots[0].id, -1) === null}
                  onPress={() => moveSuperset(block.slots[0].id, -1)}
                />
                <Button
                  label="Move Superset down"
                  name={block.slots.map(exerciseNameOf).join(" + ")}
                  disabled={moveBlock(active, block.slots[0].id, 1) === null}
                  onPress={() => moveSuperset(block.slots[0].id, 1)}
                />
              </View>
            )}
          </View>
        ),
      )}
      {notPerformed.map((e) => (
        <NotPerformedExercise key={e.id} exercise={e} unit={unit} bodyWeightKg={bodyWeightKg} />
      ))}
      {session.cardioLogs.map((log) => (
        <Card key={log.id}>
          <Text testID="cardio-log" className="font-body text-body text-text">
            {cardioLogText(log, unit)}
          </Text>
        </Card>
      ))}
      {unfinished && (
        <View className="gap-2">
          <Button
            label="Add Exercise"
            onPress={() => router.push({ pathname: "/sessions/[id]/add-exercise", params: { id: sessionId } })}
          />
          <Button label="Add cardio" onPress={() => router.push({ pathname: "/sessions/[id]/add-cardio", params: { id: sessionId } })} />
          <Button
            label="Finish Session"
            onPress={() => {
              api.finishSession(sessionId);
              rest.cancelAlert();
              router.replace({ pathname: "/sessions/[id]/report", params: { id: sessionId } });
            }}
          />
        </View>
      )}
    </Screen>
  );
}
