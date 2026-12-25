import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Keyboard, View } from "react-native";
import type { DeletedSetLog, SessionExercise, SetLogEntry } from "../data/sessions";
import { recordsBySet, volumeAheadKg } from "../domain/live-comparison";
import { restAppliesAfter, slotBlocks } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { CardioLogRow } from "./session/CardioLogRow";
import { ExerciseSets, NotPerformedExercise, type FocusRequest } from "./session/ExerciseSets";
import { ReorderSheet } from "./session/ReorderSheet";
import { RestBar } from "./session/RestBar";
import { SessionProgress } from "./session/SessionProgress";
import { sessionStoreOf } from "./session/sessionStore";
import { activeOf, currentOf, endRest, isHardRow, logRow, logSet, moveRest, sessionView } from "./session/sessionSteps";
import { NO_DRAFT, type ExerciseDraft, type OpenRow } from "./session/setRows";
import { exerciseNameOf } from "./sessionFormat";
import { loadAndAmountText } from "./SetLogForm";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";
import { UNDO_MS } from "./useUndoableDelete";

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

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
  const [store] = useState(() => {
    const opened = sessionStoreOf(api);
    opened.reread();
    return opened;
  });
  const session = useSyncExternalStore(store.subscribe, () => store.session(sessionId));
  const drafts = useSyncExternalStore(store.subscribe, () => store.drafts(sessionId));
  const refresh = store.saved;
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
      store.saved();
      setBodyWeightKg(api.getBodyWeightKg(store.session(sessionId).startedAt));
      // Leaving the screen, for another one or for good, completes an edit whose field was never left.
      return () => commit();
    }, [api, store, sessionId, commit]),
  );

  const profile = api.getActiveGymProfile();
  const unfinished = session.endedAt === null;
  // Skipped and swapped-out Exercises are shown apart, so Supersets and rest follow the Exercises still to do.
  const active = activeOf(session);
  const notPerformed = session.exercises.filter((e) => e.status !== "active");
  const reorder = (orderedIds: string[]) => {
    api.reorderSessionExercises(sessionId, orderedIds);
    refresh();
  };

  // Each Exercise's rows as they read, for its table and for what the screen says around the tables: where the Session stands and
  // what comes next.
  const { exercises, next } = sessionView(store, session, drafts, unit);
  const current = next?.exercise ?? null;
  const log = (exercise: SessionExercise) => (rows: ExerciseDraft, row: OpenRow) => {
    const keyboard = Keyboard.isVisible();
    // ✓ leaves whatever logged set was being edited.
    commit();
    logRow(api, sessionId, { exerciseId: exercise.id, table: rows, row }, currentTime());
    const upNext = currentOf(activeOf(store.session(sessionId)), store.drafts(sessionId));
    setFocus(upNext && { exerciseId: upNext.id, keyboard });
  };
  const comparedSets = exercises.map(({ exercise, rows }) => ({
    loadType: exercise.loadType,
    sets: rows.flatMap((row) => (row.kind === "logged" ? [{ now: row.log, before: row.previous ?? null }] : [])),
  }));
  const hardRows = exercises.flatMap((e) => e.rows.filter(isHardRow));
  const done = hardRows.filter((row) => row.kind === "logged").length;
  const nextText =
    next &&
    [
      exerciseNameOf(next.exercise),
      next.row.problems.length === 0 && loadAndAmountText(next.row.entry, next.exercise.loadType, unit),
      next.row.side,
    ]
      .filter(Boolean)
      .join(" · ");

  const table = (exercise: SessionExercise) => {
    const past = store.past(exercise);
    const setLogs = [...exercise.setLogs].sort((a, b) => a.recordedAt - b.recordedAt);
    const { startedAt } = session;
    const records = recordsBySet(past.performances, { sessionId, startedAt, bodyWeightKg, loadType: exercise.loadType, setLogs });
    return (
      <ExerciseSets
        key={exercise.id}
        exercise={exercise}
        details={api.getExercise(exercise.exerciseId)}
        history={past}
        records={records}
        profile={profile}
        unit={unit}
        bodyWeightKg={bodyWeightKg}
        showRest={restAppliesAfter(active, exercise.id)}
        draft={drafts[exercise.id] ?? NO_DRAFT}
        onDraft={(draft) => store.setDraft(sessionId, exercise.id, draft)}
        current={exercise.id === current?.id}
        focus={focus?.exerciseId === exercise.id ? focus : null}
        onFocused={() => setFocus(null)}
        onRecord={(entry) => logSet(api, sessionId, exercise.id, entry, currentTime())}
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
                onSwap: () => router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: exercise.id } }),
                onSkip: () => {
                  api.skipSessionExercise(exercise.id);
                  refresh();
                },
                onReorder: active.length > 1 ? () => setReordering(true) : null,
              }
            : null
        }
      />
    );
  };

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
        rest={unfinished ? session.rest : null}
        next={nextText}
        onAdjust={(seconds) => moveRest(api, sessionId, seconds, currentTime())}
        onSkip={() => endRest(api, sessionId)}
      />
      {unfinished && (
        <Button
          variant={current ? "secondary" : "primary"}
          size="large"
          label="Finish Session"
          onPress={() => {
            commit();
            api.finishSession(sessionId);
            store.closed();
            router.replace({ pathname: "/sessions/[id]/report", params: { id: sessionId } });
          }}
        />
      )}
    </>
  );

  return (
    <Screen
      header={
        unfinished &&
        hardRows.length > 0 && (
          <SessionProgress
            startedAt={session.startedAt}
            beat={session.rest?.endsAt ?? session.startedAt}
            done={done}
            planned={hardRows.length}
            aheadKg={volumeAheadKg(comparedSets, bodyWeightKg)}
            unit={unit}
          />
        )
      }
      footer={footer}
    >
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
