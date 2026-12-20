import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Keyboard, View } from "react-native";
import type { DeletedSetLog, SessionExercise, SetLogEntry } from "../data/sessions";
import { IDLE_REST_TIMER } from "../domain/rest-timer";
import { expectedExercise } from "../domain/set-sequence";
import { restAppliesAfter, slotBlocks } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { CardioLogRow } from "./session/CardioLogRow";
import { ExerciseSets, NotPerformedExercise, type FocusRequest } from "./session/ExerciseSets";
import { ReorderSheet } from "./session/ReorderSheet";
import { RestBar } from "./session/RestBar";
import { hasSetToLog, loggedAs, NO_DRAFT, type ExerciseDraft, type ExerciseHistory, type OpenRow } from "./session/setRows";
import { useRestTimer } from "./session/useRestTimer";
import { exerciseNameOf } from "./sessionFormat";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";
import { UNDO_MS } from "./useUndoableDelete";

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

/** The Exercise the next set is expected on; once as many sets as prescribed are logged, one where a set added by hand leaves one to log. */
const currentOf = (active: readonly SessionExercise[], drafts: Record<string, ExerciseDraft>) =>
  expectedExercise(active) ?? active.find((e) => hasSetToLog(drafts[e.id] ?? NO_DRAFT)) ?? null;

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
  const refresh = useCallback(() => setSession(api.getSession(sessionId)!), [api, sessionId]);
  const rest = useRestTimer(sessionId);
  // Edits of logged sets that can be saved, by Set Log: written once completed, never keystroke by keystroke, so that one
  // that ends in something that cannot be saved leaves the Set Log as it was.
  const held = useRef(new Map<string, SetLogEntry>());
  const hold = (setLogId: string, entry: SetLogEntry | null) => {
    if (entry) held.current.set(setLogId, entry);
    else held.current.delete(setLogId);
  };
  /** Saves what is held and reads the Session again, as the next edit of a Set Log is built from what was read. */
  const commit = useCallback(() => {
    if (held.current.size === 0) return;
    const edits = [...held.current];
    held.current.clear();
    for (const [setLogId, entry] of edits) api.updateSetLog(setLogId, entry);
    refresh();
  }, [api, refresh]);
  // A field still focused is not left when the app goes to the background, so its edit is completed here.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") commit();
    });
    return () => subscription.remove();
  }, [commit]);
  // Each Exercise's table rows and what is typed into them, by Session Exercise, so they outlive a table drawn elsewhere.
  const [drafts, setDrafts] = useState<Record<string, ExerciseDraft>>({});
  const setDraft = (id: string, draft: ExerciseDraft) => setDrafts((all) => ({ ...all, [id]: draft }));
  // Asks the next set's field to take the focus after a ✓; the row that takes it ends the request.
  const [focus, setFocus] = useState<(FocusRequest & { exerciseId: string }) | null>(null);
  const [reordering, setReordering] = useState(false);
  // The Set Log deleted last, while it can still be brought back.
  const [deleted, setDeleted] = useState<DeletedSetLog | null>(null);
  useEffect(() => {
    if (!deleted) return;
    const id = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [deleted]);
  // Bodyweight and assisted sets are measured with the body weight of the Session's day, as in its Session Report.
  const [bodyWeightKg, setBodyWeightKg] = useState(() => api.getBodyWeightKg(session.startedAt));
  // The Exercise picker is its own screen; coming back from it shows the Exercise it added. A Weigh-in recorded meanwhile counts.
  useFocusEffect(
    useCallback(() => {
      const current = api.getSession(sessionId)!;
      setSession(current);
      setBodyWeightKg(api.getBodyWeightKg(current.startedAt));
      // Leaving the screen, for another one or for good, completes an edit whose field was never left.
      return () => commit();
    }, [api, sessionId, commit]),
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

  const current = currentOf(active, drafts);
  const record = (exercise: SessionExercise) => (entry: SetLogEntry) => {
    const recorded = api.recordSetLog(exercise.id, entry);
    refresh();
    rest.afterSet(exercise, active);
    return recorded;
  };
  const log = (exercise: SessionExercise) => (table: ExerciseDraft, row: OpenRow) => {
    const keyboard = Keyboard.isVisible();
    // ✓ leaves whatever logged set was being edited.
    commit();
    const draft = loggedAs(table, row.key, record(exercise)(row.entry).id);
    setDraft(exercise.id, draft);
    const logged = api.getSession(sessionId)!.exercises.filter((e) => e.status === "active");
    const next = currentOf(logged, { ...drafts, [exercise.id]: draft });
    setFocus(next && { exerciseId: next.id, keyboard });
  };

  const table = (exercise: SessionExercise) => {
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
            onDraft={(draft) => setDraft(exercise.id, draft)}
            current={exercise.id === current?.id}
            focus={focus?.exerciseId === exercise.id ? focus : null}
            onFocused={() => setFocus(null)}
            onRecord={record(exercise)}
            onLog={log(exercise)}
            onUpdate={(setLogId, entry) => {
              api.updateSetLog(setLogId, entry);
              refresh();
            }}
            onHold={hold}
            onCommit={commit}
            onPlace={(places) => {
              api.placeSetLogs(places);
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
                    onReorder: active.length > 1 ? () => setReordering(true) : null,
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
          message="Set deleted"
          actionLabel="Undo"
          onAction={() => {
            api.restoreSetLog(deleted);
            setDeleted(null);
            refresh();
          }}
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
            commit();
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
      {reordering && <ReorderSheet exercises={active} onReorder={reorder} onClose={() => setReordering(false)} />}
    </Screen>
  );
}
