import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Keyboard, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { CardioLog, SessionExercise } from "../../data/sessions";
import { formatDuration } from "../../domain/cardio-log";
import type { SessionLength } from "../../domain/session-length";
import { helperTarget } from "../../domain/helper-target";
import { volumeAheadKg } from "../../domain/live-comparison";
import { platesApply } from "../../domain/plates";
import { isResting, restTimerAt } from "../../domain/rest-timer";
import { isHardSet } from "../../domain/progression";
import { warmUpSets, warmUpsLeft } from "../../domain/warm-up";
import { colors, TOUCH_TARGET } from "../../theme";
import { useAppData } from "../AppDataProvider";
import { useReportBug } from "../ReportBugMenu";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { ListRow } from "../ui/ListRow";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { Snackbar } from "../ui/Snackbar";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { UNDO_MS } from "../useUndoableDelete";
import { ExerciseMenu } from "./ExerciseMenu";
import { FinishSheet } from "./FinishSheet";
import { Ground, type Mode } from "./Ground";
import { JustLogged } from "./JustLogged";
import { ReorderSheet } from "./ReorderSheet";
import { RestChip } from "./RestChip";
import { RestStage } from "./RestStage";
import { aheadText } from "./SessionProgress";
import { Elapsed, SessionTimeSheet, useSessionTime } from "./SessionTime";
import { SetSheet } from "./SetSheet";
import { addWarmUps, hasWarmUpToDo, typeInto, warmUpsToDo, withoutWarmUps } from "./setRows";
import { SetStage } from "./SetStage";
import { SupersetSheet } from "./SupersetSheet";
import { sessionStoreOf } from "./sessionStore";
import {
  activeOf,
  addSet,
  anotherSet,
  bringBack,
  changeSuperset,
  comesAfter,
  comparedSetsOf,
  endRest,
  endText,
  finishAsks,
  followGuidance,
  goOn,
  guidedSets,
  logRow,
  isBeyond,
  isHardRow,
  leftOf,
  neighboursOf,
  noteAmount,
  noteRir,
  nothingLogged,
  onwardOf,
  removeSet,
  restAgain,
  sessionLengthOf,
  sessionView,
  setBegunAt,
  setsJustDone,
  skipExercises,
  toggleRestPause,
  undoSet,
  type NextSet,
} from "./sessionSteps";
import { Transport, type Turns } from "./Transport";
import { useRestRunning } from "./useRestRunning";
import { useSessionActions } from "./useSessionActions";
import { useSettled } from "./useSettled";
import { useSinglePress } from "./useSinglePress";
import { useSwipe } from "./useSwipe";

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

/** The two buttons in the right corner, with 4 dp between them. */
const CORNER_BUTTONS = 2 * TOUCH_TARGET + 4;

/** What was done of cardio, e.g. "Running, Treadmill 20 min". */
const cardioText = ({ exerciseId, exerciseName, durationSeconds }: CardioLog) =>
  `${exerciseName ?? exerciseId} ${formatDuration(durationSeconds)}`;

/** The player's sheets, one at a time. */
type Sheet = "set" | "menu" | "plates" | "warm-up" | "reorder" | "superset" | "finish" | "time" | null;

/** The Session's name and time over the middle of the screen; its own component, so that a second passing draws nothing but itself. */
function SessionClock({
  title,
  length,
  since,
  beat,
  onPress,
}: {
  title: string;
  length: SessionLength;
  since: number;
  beat: number;
  onPress: () => void;
}) {
  const { seconds, pace, spoken } = useSessionTime(length, since, beat);
  return (
    <PressArea
      accessibilityLabel={`${title}, ${spoken}`}
      className="items-center justify-center rounded-control bg-bg/70 px-3 py-1"
      onPress={onPress}
    >
      <Text accessibilityRole="header" numberOfLines={1} className="font-strong text-caption text-text">
        {title}
      </Text>
      <Elapsed seconds={seconds} pace={pace} />
    </PressArea>
  );
}

/**
 * The Session as a player: the set under way fills the screen on green, and once it is done the rest does on blue, by itself, until it
 * is over or the next set is started. A swipe to a side goes to another Exercise, the whole plan is a swipe up away, and a swipe down
 * leaves the Session running under the rest of the app.
 */
export function Player({
  sessionId,
  onPlan,
  onMinimise,
  onDiscard,
}: {
  sessionId: string;
  onPlan: () => void;
  onMinimise: () => void;
  onDiscard: () => void;
}) {
  const api = useAppData();
  const store = sessionStoreOf(api);
  const actions = useSessionActions(sessionId);
  const report = useReportBug();
  const unit = api.getWeightUnit() ?? "kg";
  const session = useSyncExternalStore(store.subscribe, () => store.session(sessionId));
  const drafts = useSyncExternalStore(store.subscribe, () => store.drafts(sessionId));
  useSyncExternalStore(store.subscribe, store.picked);
  const view = sessionView(store, session, drafts, unit);
  const { next, done, left } = view;
  const length = sessionLengthOf(api, session, view.sets);
  const profile = store.profile();
  const bodyWeightKg = store.bodyWeightKg(session);
  const active = activeOf(session);
  const { rest } = session;
  const canWarmUp = profile !== null && next !== null && next.exercise.loadType === "external" && !next.exercise.setLogs.some(isHardSet);
  const warming = next !== null && hasWarmUpToDo(next.table);

  const running = useRestRunning(rest);
  // The rest whose screen was left for the set after it, by its start.
  const [peeking, setPeeking] = useState<number | null>(null);
  const resting = running && rest !== null && next !== null && peeking !== rest.startedAt;
  const keyboardHeight = useKeyboardHeight();
  const { top } = useSafeAreaInsets();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [demo, setDemo] = useState<SessionExercise | null>(null);
  const once = useSinglePress();
  const mode: Mode = !next ? "end" : resting ? "rest" : running ? "look" : "set";
  /** The rest that runs on over a set only looked at. */
  const chip = mode === "look" ? rest : null;
  const settled = useSettled(mode);
  const turned = useSettled(next?.exercise.id);
  // What was skipped or logged last, while that can be taken back.
  const [undoable, setUndoable] = useState<{ message: string; undo: () => void; isSet?: true } | null>(null);
  useEffect(() => {
    if (!undoable) return undefined;
    const id = setTimeout(() => setUndoable(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [undoable]);
  // Pause and Continue take each other's place.
  const held = useSettled(rest?.pausedAt);
  const beyond = next !== null && isBeyond(store, next);
  const around = next ? neighboursOf(store, active, drafts, next.exercise) : { previous: null, next: null };
  // From a set beyond the plan it goes on to what is left to do, wherever that stands, and not to more of the same.
  const neighbours = next && beyond ? { ...around, next: onwardOf(store, active, drafts, next.exercise) } : around;
  // The set just done, with those of its round, which are asked about while the rest runs, and once nothing is left to do.
  const justDone = setsJustDone(store, session, drafts, unit, running);
  const leftOut = next ? leftOf(store, active, drafts, next.exercise) : [];
  const skip = (exercises: readonly SessionExercise[]) => {
    // One of a Superset skipped alone leaves the others to be gone on with.
    const alone = leftOut.some((e) => !exercises.includes(e));
    skipExercises(api, exercises, alone ? null : neighbours.next);
    const ids = exercises.map(({ id }) => id);
    setUndoable({ message: `Skipped ${exercises.map(exerciseNameOf).join(" + ")}`, undo: () => bringBack(api, sessionId, ids) });
  };
  const doneLast = justDone[0]?.of.exercise;
  // Another Exercise is on show already in the rest before it: on from there is past it, and leaves out nothing.
  const comes = next && comesAfter(active, doneLast, next.exercise, beyond);
  const change = resting && comes === "another";
  // One more of the Exercise done last, where the Session would go on to something else.
  const more = doneLast?.status === "active" && comes !== "same" && comes !== "round" && comes !== "beyond" ? doneLast : null;
  const onAnotherSet = more && { of: more, go: () => anotherSet(api, sessionId, more) };
  // A set added beyond the plan is no reason to go on.
  const nothingPlanned = left === (beyond && next.row.extra ? 1 : 0);
  const turns: Turns = {
    ...neighbours,
    // Pressed twice, it skips the Exercise that was on show.
    onSkip: leftOut.length > 0 && !change ? () => turned(() => skip(leftOut)) : null,
    onPrevious: () => {
      if (neighbours.previous) store.pick(neighbours.previous.id);
    },
    onNext: () => {
      if (next && neighbours.next && leftOut.length === 0) goOn(api, sessionId, next.exercise, neighbours.next);
      else if (neighbours.next) store.pick(neighbours.next.id);
      else actions.addExercise({ go: true });
    },
  };
  const swipe = useSwipe({
    onUp: onPlan,
    onDown: onMinimise,
    // To another Exercise that is there: nobody swipes to a search.
    ...(next && { onLeft: neighbours.next ? turns.onNext : undefined, onRight: turns.onPrevious }),
  });

  const log = ({ exercise, table, row }: NextSet) => {
    Keyboard.dismiss();
    const at = currentTime();
    const id = logRow(api, sessionId, { exerciseId: exercise.id, table, row }, at);
    // Within a round of a Superset no rest follows, whose screen would have the way back.
    const saved = store.session(sessionId);
    const after = saved.exercises.find((e) => e.id === exercise.id)!;
    const logged = after.setLogs.find((entry) => entry.id === id)!;
    setUndoable(
      isResting(restTimerAt(saved.rest, at))
        ? null
        : { message: `Logged ${exerciseNameOf(exercise)}`, undo: () => undoSet(api, sessionId, after, logged), isSet: true },
    );
  };
  const reorder = (ids: string[]) => {
    api.reorderSessionExercises(sessionId, ids);
    store.saved();
  };

  const inOrder = [...justDone].sort((a, b) => a.row.log.recordedAt - b.row.log.recordedAt);
  const justLogged = justDone.length > 0 && (
    <View className="gap-2">
      {inOrder.map(({ of, row }) => {
        const { exercise } = of;
        const last = exercise.id === doneLast?.id;
        return (
          <JustLogged
            key={row.log.id}
            exercise={exercise}
            row={row}
            guided={last ? guidedSets(store, of, row, unit) : null}
            past={store.past(exercise)}
            session={{ sessionId, startedAt: session.startedAt, bodyWeightKg }}
            unit={unit}
            named={justDone.length > 1}
            brief={!last}
            onAmount={(amount) => noteAmount(api, sessionId, exercise, row.log, amount, currentTime())}
            onRir={(rir) => noteRir(api, sessionId, row.log, rir, currentTime())}
            onFollow={(guided) => followGuidance(store, sessionId, of, guided)}
            // One swapped away is not come back to, so its set could not be logged again.
            {...(last &&
              exercise.status !== "swapped" && {
                onUndo: () => {
                  undoSet(api, sessionId, exercise, row.log);
                  // It brings back what was skipped since, so there is nothing of that left to take back.
                  setUndoable(null);
                },
              })}
          />
        );
      })}
    </View>
  );
  // With a set on show or a rest on, more could still be logged.
  const finish = () => {
    if (next || finishAsks(session, left)) setSheet("finish");
    else actions.finish();
  };
  const start = () => settled(() => endRest(api, sessionId, currentTime()));
  const onDemo = next && store.past(next.exercise).details ? () => setDemo(next.exercise) : null;

  let stage: ReactNode;
  if (resting) {
    stage = (
      <RestStage
        rest={rest}
        next={next}
        comes={comes!}
        unit={unit}
        turns={turns}
        justLogged={justLogged}
        onDemo={onDemo}
        onPause={() => held(() => toggleRestPause(api, sessionId, currentTime()))}
        onStart={start}
        onPeek={() => setPeeking(rest.startedAt)}
        onAnotherSet={onAnotherSet}
        nothingPlanned={nothingPlanned}
        onFinish={finish}
      />
    );
  } else if (next) {
    stage = (
      <SetStage
        // Another Exercise comes in as a new screen. The set looked at stays as its rest ends, with what is being typed.
        key={next.exercise.id}
        sessionId={sessionId}
        next={next}
        unit={unit}
        bodyWeightKg={bodyWeightKg}
        underWay={mode === "set"}
        since={setBegunAt(store, session)}
        turns={turns}
        onDemo={onDemo}
        onOptions={() => setSheet("set")}
        warmUps={canWarmUp ? { underWay: warming, onOpen: () => setSheet("warm-up") } : null}
        onAddSet={
          mode === "set" && isHardRow(next.row) && next.row === next.rows.at(-1) ? () => addSet(api, sessionId, next.exercise) : null
        }
        // Nobody planned this set: it may as well be the end. Before the first there is nothing to finish.
        onFinish={nothingPlanned && !nothingLogged(session) && isHardRow(next.row) ? finish : null}
        onDone={once(() => settled(() => log(next)))}
        onStart={start}
      />
    );
  } else {
    const nothing = session.exercises.length === 0 && session.cardioLogs.length === 0;
    const ahead = volumeAheadKg(comparedSetsOf(view.counted), bodyWeightKg);
    const add = () => actions.addExercise({ go: true });
    stage = (
      <View className="flex-1 gap-3 px-4 pb-4">
        <View className="flex-1 justify-center">
          {nothing ? (
            <EmptyState icon="dumbbell" title="No Exercises yet" message="Add the first one to start." />
          ) : (
            <EmptyState
              icon="check"
              title={endText(session, done)}
              message={[
                done > 0 && `${done} ${done === 1 ? "set" : "sets"}`,
                ...session.cardioLogs.map((cardio) => cardioText(cardio)),
                ahead && aheadText(ahead, unit),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          )}
        </View>
        {justLogged}
        {onAnotherSet && (
          <View className="flex-row justify-center">
            <Button
              size="link"
              icon="plus"
              label="Extra set"
              accessibilityLabel={`Extra set of ${exerciseNameOf(onAnotherSet.of)}`}
              onPress={onAnotherSet.go}
            />
          </View>
        )}
        <Transport
          left={nothing ? null : <RoundButton look="plain" size="large" icon="plus" accessibilityLabel="Add Exercise" onPress={add} />}
          right={<RoundButton look="plain" size="large" icon="run" accessibilityLabel="Add cardio" onPress={actions.addCardio} />}
        >
          {nothing ? (
            <Button variant="primary" size="player" icon="plus" label="Add Exercise" onPress={add} />
          ) : (
            <Button variant="primary" size="player" icon="flag-checkered" label="Finish Session" onPress={once(() => settled(finish))} />
          )}
        </Transport>
      </View>
    );
  }

  const close = () => setSheet(null);
  const name = next ? exerciseNameOf(next.exercise) : session.title;
  const details = next && store.past(next.exercise).details;
  // As in the set table: plates need a bar the Gym Profile has, and warm-ups an external-weight Exercise before its first Hard Set.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const target = next && helperTarget(next.row.load, unit, next.exercise.prescription?.loadKg ?? null);
  const warmUps =
    sheet !== "warm-up" || !next || !profile || !details
      ? []
      : warming
        ? warmUpsToDo(next.rows)
        : target?.kind === "load"
          ? warmUpsLeft(warmUpSets(profile, details, target, unit), next.exercise.setLogs)
          : [];
  const sheets = (
    <>
      {sheet === "set" && next && (
        <SetSheet
          exercise={next.exercise}
          number={next.row.number}
          label={next.row.label}
          setType={next.row.setType}
          side={next.row.side}
          rir={next.row.rir}
          note={next.row.note}
          load={{ kg: next.row.entry.loadKg, bodyWeightKg, unit }}
          performances={store.past(next.exercise).performances}
          onChange={(changes) => store.setDraft(sessionId, next.exercise.id, typeInto(next.table, next.row.key, changes))}
          remove={
            next.row.removable
              ? { label: "Remove set", onPress: () => removeSet(api, sessionId, next.exercise, next.table, next.row) }
              : null
          }
          onClose={close}
        />
      )}
      {sheet === "menu" && (
        <ExerciseMenu
          name={name}
          onDemo={next && details && (() => setDemo(next.exercise))}
          onPlates={hasPlates ? () => setSheet("plates") : null}
          onWarmUp={canWarmUp ? () => setSheet("warm-up") : null}
          changes={
            next && {
              onSwap: () => actions.swap(next.exercise.id),
              onReorder: active.length > 1 ? () => setSheet("reorder") : null,
              onSuperset: active.length > 1 ? () => setSheet("superset") : null,
              onSkip: () => skip([next.exercise]),
            }
          }
          onClose={close}
        >
          <ListRow
            chevron={false}
            icon="plus"
            title="Add Exercise"
            onPress={() => {
              close();
              actions.addExercise({ go: false });
            }}
          />
          <ListRow
            chevron={false}
            icon="run"
            title="Add cardio"
            onPress={() => {
              close();
              actions.addCardio();
            }}
          />
          {next && <ListRow chevron={false} icon="flag-checkered" title="Finish Session" onPress={finish} />}
          <ListRow
            chevron={false}
            icon="bug-outline"
            title="Report a bug"
            onPress={() => {
              close();
              void report();
            }}
          />
        </ExerciseMenu>
      )}
      {sheet === "plates" && profile && target && (
        <BottomSheet title="Plates" onClose={close}>
          <PlateCalculatorPanel target={target} profile={profile} unit={unit} />
          <Button label="Done" name="with plates" onPress={close} />
        </BottomSheet>
      )}
      {sheet === "warm-up" && next && target && (
        <BottomSheet title="Warm-up" onClose={close}>
          <WarmUpPanel
            target={target}
            sets={warmUps}
            unit={unit}
            name={name}
            underWay={warming}
            onAdd={() => {
              store.setDraft(sessionId, next.exercise.id, addWarmUps(next.table, next.exercise, warmUps));
              // It stays on show, as also one of a Superset does.
              store.pick(next.exercise.id);
              close();
            }}
            onSkip={() => {
              store.setDraft(sessionId, next.exercise.id, withoutWarmUps(next.table));
              close();
            }}
          />
        </BottomSheet>
      )}
      {sheet === "reorder" && <ReorderSheet exercises={active} onReorder={reorder} onClose={close} />}
      {sheet === "superset" && next && (
        <SupersetSheet
          exercise={next.exercise}
          active={active}
          onChange={(other) => changeSuperset(api, sessionId, next.exercise, other)}
          onClose={close}
        />
      )}
      {sheet === "time" && (
        <SessionTimeSheet
          length={length}
          since={session.startedAt}
          setsLeft={left}
          onChange={(minutes) => {
            api.setSessionMinutes(sessionId, minutes);
            store.saved();
          }}
          onClose={close}
        />
      )}
      {sheet === "finish" && (
        <FinishSheet
          nothingLogged={nothingLogged(session)}
          setsLeft={left}
          onFinish={actions.finish}
          onDiscard={onDiscard}
          onClose={close}
        />
      )}
      {demo && <DemoSheet exercise={store.past(demo).details!} visible onClose={() => setDemo(null)} />}
    </>
  );

  return (
    <SafeAreaView
      edges={["right", "bottom", "left"]}
      // The keyboard's height is measured from above the bottom inset, as in `Screen`.
      style={{ flex: 1, backgroundColor: colors.bg, paddingBottom: keyboardHeight }}
    >
      <Ground mode={mode} rest={rest} />
      {/* The sheets stay outside: a touch in one is heard by what they are drawn in. */}
      <View testID="player" className="flex-1" {...swipe}>
        {stage}
      </View>
      {keyboardHeight === 0 && (
        <View pointerEvents="box-none" style={{ top }} className="absolute left-0 right-0">
          {/* The left side is as wide as the right, so that the title stands over the middle of what is below it. The rest needs that room. */}
          <View pointerEvents="box-none" className="flex-row items-center gap-2 px-4 pt-2">
            <View pointerEvents="box-none" style={{ width: chip ? TOUCH_TARGET : CORNER_BUTTONS }} className="flex-row justify-between">
              <RoundButton icon="chevron-down" accessibilityLabel="Minimise Session" onPress={onMinimise} />
              {/* In the room left of the title, so that it moves nothing as it comes and goes. */}
              {mode === "set" && doneLast && (
                <RoundButton
                  icon="timer-refresh-outline"
                  accessibilityLabel="Back to rest"
                  onPress={() =>
                    settled(() => {
                      setPeeking(null);
                      restAgain(api, sessionId, currentTime());
                    })
                  }
                />
              )}
            </View>
            <View pointerEvents="box-none" className="flex-1 items-center">
              {chip ? (
                <RestChip rest={chip} onOpen={() => setPeeking(null)} />
              ) : (
                <SessionClock
                  title={session.title}
                  length={length}
                  since={session.startedAt}
                  beat={rest?.endsAt ?? session.startedAt}
                  onPress={() => setSheet("time")}
                />
              )}
            </View>
            <View pointerEvents="box-none" style={{ width: CORNER_BUTTONS }} className="flex-row justify-between">
              <RoundButton icon="playlist-check" accessibilityLabel="Whole plan" onPress={onPlan} />
              <RoundButton icon="dots-vertical" accessibilityLabel="More options" onPress={() => setSheet("menu")} />
            </View>
          </View>
        </View>
      )}
      {/* The last set of all is told with its own Undo. */}
      {undoable && (next || !undoable.isSet) && keyboardHeight === 0 && (
        // Under the buttons in the corners: at the bottom it would lie on what is pressed next.
        <View style={{ top: top + 64 }} className="absolute left-4 right-4">
          <Snackbar
            message={undoable.message}
            actionLabel="Undo"
            onAction={() => {
              undoable.undo();
              setUndoable(null);
            }}
          />
        </View>
      )}
      {sheets}
    </SafeAreaView>
  );
}
