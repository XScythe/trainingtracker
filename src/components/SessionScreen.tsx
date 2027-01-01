import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Keyboard, View } from "react-native";
import { volumeAheadKg } from "../domain/live-comparison";
import { slotBlocks } from "../domain/superset";
import { CardioLogActions } from "./CardioLogActions";
import { useDeletedCardio } from "./useDeletedCardio";
import { CardioLogRow } from "./session/CardioLogRow";
import { NotPerformedExercise, type FocusRequest } from "./session/ExerciseSets";
import { FinishSheet } from "./session/FinishSheet";
import { RemoveExerciseSheet } from "./session/RemoveExerciseSheet";
import { ReorderSheet } from "./session/ReorderSheet";
import { RestBar } from "./session/RestBar";
import { SessionProgress } from "./session/SessionProgress";
import { SessionTimeSheet } from "./session/SessionTime";
import { useSessionActions } from "./session/useSessionActions";
import { useRemoveExercise } from "./session/useRemoveExercise";
import { useSinglePress } from "./session/useSinglePress";
import { SupersetSheet } from "./session/SupersetSheet";
import { SessionTable, type TableActions } from "./session/SessionTable";
import type { FocusField } from "./session/SetTable";
import { isHardRow, useLiveSession, type ExerciseSetsRead } from "./session/liveSessionModule";
import { exerciseNameOf } from "./sessionFormat";
import { loadAndAmountText } from "./SetLogForm";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";
import { useWhileUndoable } from "./useUndoableDelete";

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
  const live = useLiveSession(sessionId);
  const router = useRouter();
  useState(() => live.reread());
  // A field still focused is not left when the app goes to the background, so its edit is completed here.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") live.commitEdits();
    });
    return () => subscription.remove();
  }, [live]);
  // What is typed over a logged set does not outlive the screen: it is saved if it can be.
  useEffect(() => () => live.leaveEdits(), [live]);
  // Asks the next set's field to take the focus after a ✓; the row that takes it ends the request.
  const [focus, setFocus] = useState<(FocusRequest & { exerciseId: string }) | null>(null);
  // The fields that can take it: the first of each open row, by Session Exercise and row.
  const [fields] = useState(() => new Map<string, Map<number, FocusField>>());
  const [reordering, setReordering] = useState(false);
  // The Exercise whose Superset is being chosen, by its id.
  const [joining, setJoining] = useState<string | null>(null);
  // The Exercises whose sets are shown: the one being done, and those opened by hand or by having been it.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  // The Set Log deleted or taken back last, while that can still be undone, and the Exercise it is of.
  const [deleted, setDeleted] = useWhileUndoable<{ message: string; undo: () => void; of: string }>();
  const deletedCardio = useDeletedCardio(live.refresh);
  const [finishing, setFinishing] = useState(false);
  const [timing, setTiming] = useState(false);
  // The footer's button is the next set's as soon as one is logged, and then Finish Session.
  const leads = useSessionActions(sessionId);
  const once = useSinglePress();
  // The Exercise picker is its own screen; coming back from it shows the Exercise it added. A Weigh-in recorded meanwhile counts.
  useFocusEffect(
    useCallback(() => {
      live.refresh();
      // Leaving the screen, for another one or for good, completes an edit whose field was never left.
      return () => live.commitEdits();
    }, [live]),
  );

  // Skipped and swapped-out Exercises are shown apart, so Supersets and rest follow the Exercises still to do.
  // Each Exercise's rows are as they read, for its table and for what the screen says around the tables: where the Session stands and
  // what comes next. Bodyweight and assisted sets are measured with the body weight of the Session's day, as in its Session Report.
  const view = live.read({ planned: true });
  const { session, unit, bodyWeightKg, active, next, done, left, rest, length } = view;
  const unfinished = session.endedAt === null;
  const notPerformed = session.exercises.filter((e) => e.status !== "active");
  const joined = active.find((e) => e.id === joining);
  const setsOf = new Map(view.exercises.map((sets) => [sets.exercise.id, sets]));
  const removal = useRemoveExercise(live, session);
  // One of an Exercise since removed cannot be taken back.
  const offered = deleted && session.exercises.some((e) => e.id === deleted.of) ? deleted : null;
  const askRemoval = removal.ask;
  const current = next?.exercise ?? null;
  if (current && opened[current.id] === undefined) setOpened({ ...opened, [current.id]: true });
  const actions = useMemo<TableActions>(
    () => ({
      onFocused: () => setFocus(null),
      onField: (id, key, field) => {
        const rows = fields.get(id) ?? new Map<number, FocusField>();
        if (field) rows.set(key, field);
        else rows.delete(key);
        fields.set(id, rows);
      },
      onLog: (sets, row) => {
        const keyboard = Keyboard.isVisible();
        const { id } = sets.exercise;
        live.log(sets, row, currentTime());
        const upNext = live.read({ planned: true }).due;
        setFocus(upNext && { exerciseId: upNext.id, keyboard });
        if (!upNext || !keyboard) return;
        // A focused field sends the keyboard away as its row goes, and Android may then not bring it back for the next one: the
        // focus moves on while the logged row is still there. A row this ✓ adds takes it once drawn.
        const waiting = [...(fields.get(upNext.id) ?? [])].filter(([key]) => upNext.id !== id || key !== row.key);
        waiting.sort(([a], [b]) => a - b)[0]?.[1].focus();
      },
      onUndoable: (of, message, undo) => setDeleted({ message, undo, of }),
      onSwap: (id) => router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: id } }),
      onReorder: () => setReordering(true),
      onSuperset: setJoining,
      onRemove: askRemoval,
      onToggle: (id) => setOpened((all) => ({ ...all, [id]: !all[id] })),
      onPlay: (id) => {
        live.turnTo(id);
        onPlay?.();
      },
      onResume: onPlay,
    }),
    [onPlay, live, sessionId, router, fields, setFocus, setDeleted, setReordering, setJoining, askRemoval],
  );
  const table = (sets: ExerciseSetsRead) => {
    const { exercise } = sets;
    return (
      <SessionTable
        key={exercise.id}
        live={live}
        sets={sets}
        startedAt={session.startedAt}
        unit={unit}
        bodyWeightKg={bodyWeightKg}
        showRest={live.restsAfter(exercise)}
        current={exercise.id === current?.id}
        open={opened[exercise.id] ?? false}
        focus={focus?.exerciseId === exercise.id ? focus : null}
        unfinished={unfinished}
        canReorder={active.length > 1}
        actions={actions}
      />
    );
  };
  const askOrFinish = () => {
    if (view.finishAsks) setFinishing(true);
    else leads.finish();
  };

  const footer = (unfinished || offered || deletedCardio.snackbar) && (
    <>
      {deletedCardio.snackbar}
      {view.removal && <Snackbar message={view.removal.message} actionLabel="Undo" onAction={view.removal.undo} />}
      {offered && (
        <Snackbar
          message={offered.message}
          actionLabel="Undo"
          onAction={() => {
            offered.undo();
            setDeleted(null);
          }}
        />
      )}
      <RestBar
        rest={unfinished ? rest : null}
        onPause={() => live.pauseOrResumeRest(currentTime())}
        onSkip={() => live.endRest(currentTime())}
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
            onPress={once(() => actions.onLog(next, next.row))}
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
            aheadKg={volumeAheadKg(view.compared, bodyWeightKg)}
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
          table(setsOf.get(block.slot.id)!)
        ) : (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${block.slots.map(exerciseNameOf).join(" + ")}`}
            className="gap-2 border-l-4 border-text-muted pl-3"
          >
            <SectionHeader title="Superset" />
            {block.slots.map((slot) => table(setsOf.get(slot.id)!))}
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
          onBringBack={unfinished && e.status === "skipped" ? () => live.bringBack(e.id) : null}
          onRemove={unfinished && e.status === "skipped" ? () => removal.ask(e) : null}
        />
      ))}
      {reordering && <ReorderSheet exercises={active} onReorder={live.reorder} onClose={() => setReordering(false)} />}
      {removal.asked && (
        <RemoveExerciseSheet exercise={removal.asked} onConfirm={() => removal.confirm(removal.asked!)} onClose={removal.close} />
      )}
      {joined && (
        <SupersetSheet
          exercise={joined}
          active={active}
          onChange={(other) => live.changeSuperset(joined, other)}
          onClose={() => setJoining(null)}
        />
      )}
      {timing && (
        <SessionTimeSheet
          length={length}
          since={session.startedAt}
          setsLeft={left}
          onChange={live.setMinutes}
          onClose={() => setTiming(false)}
        />
      )}
      {finishing && (
        <FinishSheet
          nothingLogged={view.nothingLogged}
          setsLeft={left}
          onFinish={leads.finish}
          onDiscard={onDiscard}
          onClose={() => setFinishing(false)}
        />
      )}
    </Screen>
  );
}
