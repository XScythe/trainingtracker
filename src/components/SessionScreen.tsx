import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { Keyboard, View } from "react-native";
import type { DeletedSetLog, SessionExercise, SetLogEntry } from "../data/sessions";
import { isHardSet } from "../domain/progression";
import { IDLE_REST_TIMER } from "../domain/rest-timer";
import { expectedExercise, openSets } from "../domain/set-sequence";
import { moveBlock, moveWithinSuperset, restAppliesAfter, slotBlocks } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { CardioLogRow } from "./session/CardioLogRow";
import { ExerciseSets, NotPerformedExercise } from "./session/ExerciseSets";
import { RestBar } from "./session/RestBar";
import { NO_DRAFT, withoutRow, type ExerciseDraft, type ExerciseHistory, type OpenRow } from "./session/setRows";
import { useRestTimer } from "./session/useRestTimer";
import { exerciseNameOf } from "./sessionFormat";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";

/**
 * What history says of a Session Exercise. Derived when the Exercise appears, never stored. Past Sessions are edited from History,
 * which this screen is not beneath, so it appears again, and derives again, after any such edit.
 */
function FromHistory({ sessionExerciseId, children }: { sessionExerciseId: string; children: (history: ExerciseHistory) => ReactNode }) {
  const api = useAppData();
  const [history] = useState(() => ({
    previous: api.getPreviousPerformance(sessionExerciseId),
    suggestion: api.getProgressionSuggestion(sessionExerciseId),
  }));
  return children(history);
}

/**
 * The live Session: its Exercises in order, Supersets grouped, each a set table whose rows are typed and logged in place.
 * The Rest Timer and Finish Session sit at the bottom. The ✓ of the next expected set is the screen's accent; once every
 * prescribed set is logged, Finish Session is. Every Set Log is saved the moment it is recorded, and one deleted can be
 * restored from the snackbar; finishing stamps the end time.
 */
export function SessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  const refresh = () => setSession(api.getSession(sessionId)!);
  const rest = useRestTimer(sessionId);
  // What has been typed for the sets still to log, by Session Exercise, so it outlives a table drawn somewhere else.
  const [drafts, setDrafts] = useState<Record<string, ExerciseDraft>>({});
  // Moves the keyboard to the next set after one is logged from it.
  const [focus, setFocus] = useState(0);
  // The Set Log deleted last, while it can still be brought back.
  const [deleted, setDeleted] = useState<DeletedSetLog | null>(null);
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

  // Once every prescribed set is logged, a set added by hand is the one expected.
  const current = expectedExercise(active) ?? active.find((e) => (drafts[e.id]?.added ?? 0) > 0) ?? null;
  const record = (exercise: SessionExercise) => (entry: SetLogEntry) => {
    api.recordSetLog(exercise.id, entry);
    refresh();
    rest.afterSet(exercise, active);
  };
  const log =
    (exercise: SessionExercise, { previous }: ExerciseHistory) =>
    (row: OpenRow) => {
      const draft = drafts[exercise.id] ?? NO_DRAFT;
      const typing = Keyboard.isVisible();
      record(exercise)(row.entry);
      // An added set that was logged is no longer one still to add.
      const lastTime = previous?.sets.length ?? 0;
      const left = (e: SessionExercise) => openSets(e, lastTime, 0).length;
      const logged = api.getSession(sessionId)!.exercises.find((e) => e.id === exercise.id)!;
      const used = isHardSet(row.entry) && left(logged) >= left(exercise) && draft.added > 0;
      setDrafts((all) => ({
        ...all,
        [exercise.id]: { rows: withoutRow(draft.rows, row.openIndex), added: draft.added - (used ? 1 : 0) },
      }));
      if (typing) setFocus((n) => n + 1);
    };

  const table = (exercise: SessionExercise) => {
    // In a Superset, Move up and Move down reorder within it; a single Exercise moves past whole blocks.
    const superset = slotBlocks(active)
      .flatMap((b) => (b.kind === "superset" ? [b.slots] : []))
      .find((slots) => slots.some((e) => e.id === exercise.id));
    return (
      <FromHistory key={exercise.id} sessionExerciseId={exercise.id}>
        {(history) => (
          <ExerciseSets
            exercise={exercise}
            details={api.getExercise(exercise.exerciseId)}
            history={history}
            profile={profile}
            unit={unit}
            bodyWeightKg={bodyWeightKg}
            showRest={restAppliesAfter(active, exercise.id)}
            draft={drafts[exercise.id] ?? NO_DRAFT}
            onDraft={(draft) => setDrafts((all) => ({ ...all, [exercise.id]: draft }))}
            current={exercise.id === current?.id}
            focus={focus}
            onRecord={record(exercise)}
            onLog={log(exercise, history)}
            onUpdate={(setLogId, entry) => {
              api.updateSetLog(setLogId, entry);
              refresh();
            }}
            onDelete={(setLogId) => {
              setDeleted(api.deleteSetLog(setLogId));
              refresh();
            }}
            changes={
              unfinished
                ? {
                    onSwap: () =>
                      router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: exercise.id } }),
                    onSkip: () => {
                      api.skipSessionExercise(exercise.id);
                      refresh();
                    },
                    moveTo: (by) => (superset ? moveWithinSuperset(active, exercise.id, by) : moveBlock(active, exercise.id, by)),
                    superset: superset
                      ? { name: superset.map(exerciseNameOf).join(" + "), moveTo: (by) => moveBlock(active, superset[0].id, by) }
                      : null,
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
  const footer = (unfinished || deleted) && (
    <>
      {deleted && (
        <Snackbar
          key={deleted.id}
          message="Set deleted"
          actionLabel="Undo"
          name="delete set"
          onAction={() => {
            api.restoreSetLog(deleted);
            setDeleted(null);
            refresh();
          }}
          onDismiss={() => setDeleted(null)}
        />
      )}
      <RestBar
        timer={timer}
        now={rest.now}
        alertMayBeLate={rest.alertMayBeLate}
        onAllowExactAlarms={rest.allowExactAlarms}
        onAdjust={rest.adjust}
        onSkip={rest.skip}
      />
      {unfinished && (
        <Button
          variant={current ? "secondary" : "primary"}
          size="large"
          label="Finish Session"
          onPress={() => {
            api.finishSession(sessionId);
            rest.cancelAlert();
            router.replace({ pathname: "/sessions/[id]/report", params: { id: sessionId } });
          }}
        />
      )}
    </>
  );

  return (
    <Screen footer={footer}>
      <SectionHeader variant="title" title={session.title} />
      {active.length === 0 && notPerformed.length === 0 && <EmptyState icon="dumbbell" title="No Exercises yet." />}
      {slotBlocks(active).map((block) =>
        block.kind === "slot" ? (
          table(block.slot)
        ) : (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${block.slots.map(exerciseNameOf).join(" + ")}`}
            className="gap-2 border-l-4 border-text-muted pl-3"
          >
            <SectionHeader title="Superset" />
            {block.slots.map(table)}
          </View>
        ),
      )}
      {notPerformed.map((e) => (
        <NotPerformedExercise key={e.id} exercise={e} unit={unit} bodyWeightKg={bodyWeightKg} />
      ))}
      {session.cardioLogs.map((cardio) => (
        <CardioLogRow key={cardio.id} log={cardio} unit={unit} />
      ))}
      {unfinished && (
        <View className="gap-2">
          <Button
            label="Add Exercise"
            onPress={() => router.push({ pathname: "/sessions/[id]/add-exercise", params: { id: sessionId } })}
          />
          <Button label="Add cardio" onPress={() => router.push({ pathname: "/sessions/[id]/add-cardio", params: { id: sessionId } })} />
        </View>
      )}
    </Screen>
  );
}
