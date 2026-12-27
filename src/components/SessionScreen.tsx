import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState, Keyboard, View } from "react-native";
import type { SessionExercise } from "../data/sessions";
import { volumeAheadKg } from "../domain/live-comparison";
import { restAppliesAfter, slotBlocks } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { CardioLogActions } from "./CardioLogActions";
import { useDeletedCardio } from "./useDeletedCardio";
import { CardioLogRow } from "./session/CardioLogRow";
import { NotPerformedExercise, type FocusRequest } from "./session/ExerciseSets";
import { FinishSheet } from "./session/FinishSheet";
import { ReorderSheet } from "./session/ReorderSheet";
import { RestBar } from "./session/RestBar";
import { SessionProgress } from "./session/SessionProgress";
import { SessionTimeSheet } from "./session/SessionTime";
import { useSessionActions } from "./session/useSessionActions";
import { useSinglePress } from "./session/useSinglePress";
import { SupersetSheet } from "./session/SupersetSheet";
import { SessionTable, type TableActions } from "./session/SessionTable";
import type { FocusField } from "./session/SetTable";
import { sessionStoreOf } from "./session/sessionStore";
import {
  finishAsks,
  isHardRow,
  nothingLogged,
  activeOf,
  changeSuperset,
  comparedSetsOf,
  currentOf,
  endRest,
  logRow,
  removeSet,
  sessionLengthOf,
  sessionView,
  toggleRestPause,
  unlogSet,
  updateSet,
} from "./session/sessionSteps";
import { NO_DRAFT } from "./session/setRows";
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
 * The Rest Timer and one button sit at the bottom: it logs the next set, as the ✓ of its row does, and once every prescribed set
 * is logged it finishes the Session. Before that Finish Session is below the Exercises, and asks. Every Set Log is saved the moment
 * it is recorded, and one deleted can be restored from the snackbar; finishing stamps the end time.
 */
export function SessionScreen({
  sessionId,
  onPlay,
  onDiscard = () => {},
}: {
  sessionId: string;
  /** Goes to the player, for the Exercise on show there or one picked to be done next. */
  onPlay?: () => void;
  /** Leaves a Session with nothing logged, for good. */
  onDiscard?: () => void;
}) {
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
  useSyncExternalStore(store.subscribe, store.picked);
  const refresh = store.saved;
  // Edits of logged sets that can be saved are held: written once completed, never keystroke by keystroke, so that one that
  // ends in something that cannot be saved leaves the Set Log as it was.
  useSyncExternalStore(store.subscribe, store.held);
  /** Saves what is held and reads the Session again, as the next edit of a Set Log is built from what was read. */
  const commit = useCallback(() => {
    const edits = store.takeHeld();
    if (edits.size === 0) return;
    for (const [setLogId, entry] of edits) updateSet(api, sessionId, setLogId, entry, currentTime());
  }, [api, store, sessionId]);
  // A field still focused is not left when the app goes to the background, so its edit is completed here.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") commit();
    });
    return () => subscription.remove();
  }, [commit]);
  // Asks the next set's field to take the focus after a ✓; the row that takes it ends the request.
  const [focus, setFocus] = useState<(FocusRequest & { exerciseId: string }) | null>(null);
  // The fields that can take it: the first of each open row, by Session Exercise and row.
  const [fields] = useState(() => new Map<string, Map<number, FocusField>>());
  const [reordering, setReordering] = useState(false);
  // The Exercise whose Superset is being chosen, by its id.
  const [joining, setJoining] = useState<string | null>(null);
  // The Exercises whose sets are shown: the one being done, and those opened by hand or by having been it.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  // The Set Log deleted or taken back last, while that can still be undone.
  const [deleted, setDeleted] = useState<{ message: string; undo: () => void } | null>(null);
  useEffect(() => {
    if (!deleted) return;
    const id = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [deleted]);
  const deletedCardio = useDeletedCardio(refresh);
  const [finishing, setFinishing] = useState(false);
  const [timing, setTiming] = useState(false);
  // The footer's button is the next set's as soon as one is logged, and then Finish Session.
  const leads = useSessionActions(sessionId);
  const once = useSinglePress();
  // The Exercise picker is its own screen; coming back from it shows the Exercise it added. A Weigh-in recorded meanwhile counts.
  useFocusEffect(
    useCallback(() => {
      store.saved();
      // Leaving the screen, for another one or for good, completes an edit whose field was never left.
      return () => commit();
    }, [store, commit]),
  );

  const profile = store.profile();
  // Bodyweight and assisted sets are measured with the body weight of the Session's day, as in its Session Report.
  const bodyWeightKg = store.bodyWeightKg(session);
  const unfinished = session.endedAt === null;
  // Skipped and swapped-out Exercises are shown apart, so Supersets and rest follow the Exercises still to do.
  const active = activeOf(session);
  const notPerformed = session.exercises.filter((e) => e.status !== "active");
  const joined = active.find((e) => e.id === joining);
  const reorder = (orderedIds: string[]) => {
    api.reorderSessionExercises(sessionId, orderedIds);
    refresh();
  };

  // Each Exercise's rows as they read, for its table and for what the screen says around the tables: where the Session stands and
  // what comes next.
  const { counted, next, done, left, rest, sets } = sessionView(store, session, drafts, unit, { planned: true });
  const current = next?.exercise ?? null;
  const length = sessionLengthOf(api, session, sets);
  if (current && opened[current.id] === undefined) setOpened({ ...opened, [current.id]: true });
  const actions = useMemo<TableActions>(
    () => ({
      onDraft: (id, draft) => store.setDraft(sessionId, id, draft),
      onFocused: () => setFocus(null),
      onField: (id, key, field) => {
        const rows = fields.get(id) ?? new Map<number, FocusField>();
        if (field) rows.set(key, field);
        else rows.delete(key);
        fields.set(id, rows);
      },
      onLog: (id, rows, row) => {
        const keyboard = Keyboard.isVisible();
        // ✓ leaves whatever logged set was being edited.
        commit();
        logRow(api, sessionId, { exerciseId: id, table: rows, row }, currentTime());
        const upNext = currentOf(store, activeOf(store.session(sessionId)), store.drafts(sessionId));
        setFocus(upNext && { exerciseId: upNext.id, keyboard });
        if (!upNext || !keyboard) return;
        // A focused field sends the keyboard away as its row goes, and Android may then not bring it back for the next one: the
        // focus moves on while the logged row is still there. A row this ✓ adds takes it once drawn.
        const waiting = [...(fields.get(upNext.id) ?? [])].filter(([key]) => upNext.id !== id || key !== row.key);
        waiting.sort(([a], [b]) => a - b)[0]?.[1].focus();
      },
      onUpdate: (setLogId, entry) => updateSet(api, sessionId, setLogId, entry, currentTime()),
      onHold: store.hold,
      onCommit: commit,
      onPlace: (places) => {
        api.placeSetLogs(places);
        store.saved();
      },
      onDelete: (setLogId) => {
        const log = api.deleteSetLog(setLogId);
        const undo = () => {
          api.restoreSetLog(log);
          store.saved();
        };
        setDeleted({ message: "Set deleted", undo });
        store.saved();
      },
      onUnlog: (setLogId) => {
        commit();
        setDeleted({ message: "Set to log again", undo: unlogSet(api, sessionId, setLogId) });
      },
      onRemove: (exercise, rows, row) => removeSet(api, sessionId, exercise, rows, row),
      onSwap: (id) => router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: id } }),
      onSkip: (id) => {
        api.skipSessionExercise(id);
        store.saved();
      },
      onReorder: () => setReordering(true),
      onSuperset: setJoining,
      onToggle: (id) => setOpened((all) => ({ ...all, [id]: !all[id] })),
      onPlay: (id) => {
        store.pick(id);
        onPlay?.();
      },
      onResume: onPlay,
    }),
    [onPlay, api, store, sessionId, router, commit, fields, setFocus, setDeleted, setReordering, setJoining],
  );
  const table = (exercise: SessionExercise) => (
    <SessionTable
      key={exercise.id}
      exercise={exercise}
      startedAt={session.startedAt}
      sessionId={sessionId}
      past={store.past(exercise)}
      profile={profile}
      unit={unit}
      bodyWeightKg={bodyWeightKg}
      showRest={restAppliesAfter(active, exercise.id)}
      draft={drafts[exercise.id] ?? NO_DRAFT}
      current={exercise.id === current?.id}
      open={opened[exercise.id] ?? false}
      focus={focus?.exerciseId === exercise.id ? focus : null}
      unfinished={unfinished}
      canReorder={active.length > 1}
      actions={actions}
    />
  );
  const finish = () => {
    commit();
    leads.finish();
  };
  const askOrFinish = () => {
    if (finishAsks(session, left)) setFinishing(true);
    else finish();
  };

  const footer = (unfinished || deleted || deletedCardio.snackbar) && (
    <>
      {deletedCardio.snackbar}
      {deleted && (
        <Snackbar
          message={deleted.message}
          actionLabel="Undo"
          onAction={() => {
            deleted.undo();
            setDeleted(null);
          }}
        />
      )}
      <RestBar
        rest={unfinished ? rest : null}
        onPause={() => toggleRestPause(api, sessionId, currentTime())}
        onSkip={() => endRest(api, sessionId, currentTime())}
        onOpen={onPlay}
      />
      {unfinished &&
        (next ? (
          // The ✓ of the row it logs, in thumb reach however far up that is: it says what will be logged.
          <Button
            variant="primary"
            size="large"
            testID="log-next-set"
            label={
              next.row.problems.length === 0
                ? `Log ${loadAndAmountText(next.row.entry, next.exercise.loadType, unit)}`
                : `Enter ${isHardRow(next.row) ? `set ${next.row.label}` : "the warm-up"} of ${exerciseNameOf(next.exercise)}`
            }
            disabled={next.row.problems.length > 0}
            onPress={once(() => actions.onLog(next.exercise.id, next.table, next.row))}
          />
        ) : (
          <Button variant="primary" size="large" label="Finish Session" onPress={once(askOrFinish)} />
        ))}
    </>
  );

  return (
    <Screen
      header={
        unfinished &&
        done + left > 0 && (
          <SessionProgress
            startedAt={session.startedAt}
            beat={session.rest?.endsAt ?? session.startedAt}
            done={done}
            planned={done + left}
            aheadKg={volumeAheadKg(comparedSetsOf(counted), bodyWeightKg)}
            unit={unit}
            length={length}
            onPress={() => setTiming(true)}
          />
        )
      }
      footer={footer}
    >
      {active.length + notPerformed.length + session.cardioLogs.length === 0 && <EmptyState icon="dumbbell" title="No Exercises yet." />}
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
      {session.cardioLogs.map((cardio) => (
        <CardioLogRow
          key={cardio.id}
          log={cardio}
          unit={unit}
          actions={<CardioLogActions sessionId={sessionId} log={cardio} onDelete={deletedCardio.remove} />}
        />
      ))}
      {unfinished && (
        <View testID="plan-actions" className="flex-row gap-2">
          <View className="flex-1">
            <Button
              size="stacked"
              icon="plus"
              label="Exercise"
              accessibilityLabel="Add Exercise"
              onPress={() => leads.addExercise({ go: false })}
            />
          </View>
          <View className="flex-1">
            <Button size="stacked" icon="run" label="Cardio" accessibilityLabel="Add cardio" onPress={leads.addCardio} />
          </View>
          {next && (
            <View className="flex-1">
              <Button size="stacked" icon="flag-checkered" label="Finish" accessibilityLabel="Finish Session" onPress={askOrFinish} />
            </View>
          )}
        </View>
      )}
      {notPerformed.map((e) => (
        <NotPerformedExercise
          key={e.id}
          exercise={e}
          unit={unit}
          onBringBack={
            unfinished && e.status === "skipped"
              ? () => {
                  api.unskipSessionExercise(e.id);
                  refresh();
                }
              : null
          }
        />
      ))}
      {reordering && <ReorderSheet exercises={active} onReorder={reorder} onClose={() => setReordering(false)} />}
      {joined && (
        <SupersetSheet
          exercise={joined}
          active={active}
          onChange={(other) => changeSuperset(api, sessionId, joined, other)}
          onClose={() => setJoining(null)}
        />
      )}
      {timing && (
        <SessionTimeSheet
          length={length}
          since={session.startedAt}
          setsLeft={left}
          onChange={(minutes) => {
            api.setSessionMinutes(sessionId, minutes);
            refresh();
          }}
          onClose={() => setTiming(false)}
        />
      )}
      {finishing && (
        <FinishSheet
          nothingLogged={nothingLogged(session)}
          setsLeft={left}
          onFinish={finish}
          onDiscard={onDiscard}
          onClose={() => setFinishing(false)}
        />
      )}
    </Screen>
  );
}
