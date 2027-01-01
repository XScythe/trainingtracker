import { useState, type ReactNode } from "react";
import { Keyboard, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { CardioLog, SessionExercise } from "../../data/sessions";
import { formatDuration } from "../../domain/cardio-log";
import type { SessionLength } from "../../domain/session-length";
import { volumeAheadKg } from "../../domain/live-comparison";
import { colors, TOUCH_TARGET } from "../../theme";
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
import { useWhileUndoable } from "../useUndoableDelete";
import { ExerciseMenu } from "./ExerciseMenu";
import { FinishSheet } from "./FinishSheet";
import { RemoveExerciseSheet } from "./RemoveExerciseSheet";
import { Ground, type Mode } from "./Ground";
import { JustLogged } from "./JustLogged";
import { endText, isBlank, isHardRow, useLiveSession, type NextSet } from "./liveSessionModule";
import { ReorderSheet } from "./ReorderSheet";
import { RestChip } from "./RestChip";
import { RestStage } from "./RestStage";
import { aheadText } from "./SessionProgress";
import { Elapsed, SessionTimeSheet, useSessionTime } from "./SessionTime";
import { SetSheet } from "./SetSheet";
import { SetStage } from "./SetStage";
import { SupersetStage } from "./SupersetStage";
import { SupersetSheet } from "./SupersetSheet";
import { useRemoveExercise } from "./useRemoveExercise";
import { Transport, type Turns } from "./Transport";
import { usePassed } from "./usePassed";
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
  const live = useLiveSession(sessionId);
  const actions = useSessionActions(sessionId);
  const report = useReportBug();
  const view = live.read();
  const { session, unit, active, bodyWeightKg, length, next, done, left } = view;
  const { rest } = session;
  const helpers = next && live.helpers(next);

  const running = useRestRunning(rest);
  // Not over a rest: the set after it is yet to be begun.
  const probablyDone = usePassed(view.probablyDoneAt) && !running;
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
  // What was skipped or logged last, while that can be taken back, and the Exercises it was done to.
  const [undoable, setUndoable] = useWhileUndoable<{ message: string; undo: () => void; of: readonly string[]; isSet?: true }>();
  const removal = useRemoveExercise(live, session);
  // Pause and Continue take each other's place.
  const held = useSettled(rest?.pausedAt);
  const { neighbours, leftOut, justDone, doneLast, comes, more, nothingPlanned } = live.around(view, running);
  const skip = (exercises: readonly SessionExercise[]) =>
    setUndoable({
      message: `Skipped ${exercises.map(exerciseNameOf).join(" + ")}`,
      undo: live.skip(exercises, { go: true }),
      of: exercises.map((e) => e.id),
    });
  // Another Exercise is on show already in the rest before it: on from there is past it, and leaves out nothing.
  const change = resting && comes === "another";
  const onAnotherSet = more && { of: more, go: () => live.anotherSet(more) };
  const turns: Turns = {
    ...neighbours,
    // Pressed twice, it skips the Exercise that was on show.
    onSkip: leftOut.length > 0 && !change ? () => turned(() => skip(leftOut)) : null,
    onPrevious: () => {
      if (neighbours.previous) live.turnTo(neighbours.previous.id);
    },
    onNext: () => {
      if (next && neighbours.next && leftOut.length === 0) live.goOn(next.exercise, neighbours.next);
      else if (neighbours.next) live.turnTo(neighbours.next.id);
      else actions.addExercise({ go: true });
    },
  };
  const swipe = useSwipe({
    onUp: onPlan,
    onDown: onMinimise,
    // To another Exercise that is there: nobody swipes to a search.
    ...(next && { onLeft: neighbours.next ? turns.onNext : undefined, onRight: turns.onPrevious }),
  });

  const log = (set: NextSet) => {
    Keyboard.dismiss();
    // Within a round of a Superset no rest follows, whose screen would have the way back.
    const { resting: rests, undo } = live.log(set, set.row, currentTime());
    setUndoable(rests ? null : { message: `Logged ${exerciseNameOf(set.exercise)}`, undo, of: [set.exercise.id], isSet: true });
  };

  const inOrder = [...justDone].sort((a, b) => a.row.log.recordedAt - b.row.log.recordedAt);
  const justLogged = justDone.length > 0 && (
    <View className="gap-2">
      {inOrder.map(({ exercise, row, closing, guided, follow }) => {
        return (
          <JustLogged
            key={row.log.id}
            exercise={exercise}
            row={row}
            guided={guided}
            past={live.past(exercise)}
            session={{ sessionId, startedAt: session.startedAt, bodyWeightKg }}
            unit={unit}
            named={justDone.length > 1}
            brief={!closing}
            onAmount={(amount) => live.noteAmount(exercise, row.log, amount, currentTime())}
            onRir={(rir) => live.noteRir(row.log, rir, currentTime())}
            onFollow={follow}
            // One swapped away is not come back to, so its set could not be logged again.
            {...(closing &&
              exercise.status !== "swapped" && {
                onUndo: () => {
                  live.undoSet(exercise, row.log);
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
    if (next || view.finishAsks) setSheet("finish");
    else actions.finish();
  };
  const start = () => settled(() => live.endRest(currentTime()));
  const onDemo = next && live.past(next.exercise).details ? () => setDemo(next.exercise) : null;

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
        onPause={() => held(() => live.pauseOrResumeRest(currentTime()))}
        onStart={start}
        onPeek={() => setPeeking(rest.startedAt)}
        onAnotherSet={onAnotherSet}
        nothingPlanned={nothingPlanned}
        onFinish={finish}
      />
    );
  } else if (next) {
    const superset = live.superset(view, next);
    const shown = {
      live,
      next,
      unit,
      bodyWeightKg,
      underWay: mode === "set",
      since: view.begunAt,
      probablyDone,
      turns,
      onOptions: () => setSheet("set"),
      warmUps: helpers?.canWarmUp ? { underWay: helpers.warming, onOpen: () => setSheet("warm-up") } : null,
      onAddSet: mode === "set" && isHardRow(next.row) && next.row === next.rows.at(-1) ? () => live.addSet(next) : null,
      // Nobody planned this set: it may as well be the end. Before the first there is nothing to finish.
      onFinish: nothingPlanned && !view.nothingLogged && isHardRow(next.row) ? finish : null,
      onDone: once(() => settled(() => log(next))),
      onStart: start,
    };
    // Another Exercise, or Superset, comes in as a new screen. The set looked at stays as its rest ends, with what is being typed.
    stage = superset ? (
      <SupersetStage
        key={superset.id}
        {...shown}
        superset={superset}
        onDemoOf={(exercise) => (live.past(exercise).details ? () => setDemo(exercise) : null)}
      />
    ) : (
      <SetStage key={next.exercise.id} {...shown} onDemo={onDemo} />
    );
  } else {
    const nothing = isBlank(session);
    const ahead = volumeAheadKg(view.compared, bodyWeightKg);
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

  // The last set of all is told with its own Undo, and what was done to an Exercise since removed cannot be taken back.
  const offered = undoable && (next || !undoable.isSet) && session.exercises.some((e) => undoable.of.includes(e.id)) ? undoable : null;

  const close = () => setSheet(null);
  const name = next ? exerciseNameOf(next.exercise) : session.title;
  const details = next && live.past(next.exercise).details;
  const warmUps = sheet === "warm-up" && helpers ? helpers.warmUps() : [];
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
          performances={live.past(next.exercise).performances}
          onChange={(changes) => live.type(next, next.row, changes)}
          remove={next.row.removable ? { label: "Remove set", onPress: () => live.removeSet(next, next.row) } : null}
          onClose={close}
        />
      )}
      {sheet === "menu" && (
        <ExerciseMenu
          name={name}
          onDemo={next && details && (() => setDemo(next.exercise))}
          onPlates={helpers?.hasPlates ? () => setSheet("plates") : null}
          onWarmUp={helpers?.canWarmUp ? () => setSheet("warm-up") : null}
          changes={
            next && {
              onSwap: () => actions.swap(next.exercise.id),
              onReorder: active.length > 1 ? () => setSheet("reorder") : null,
              onSuperset: active.length > 1 ? () => setSheet("superset") : null,
              onSkip: () => skip([next.exercise]),
            }
          }
          onRemove={next && (() => removal.ask(next.exercise))}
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
      {sheet === "plates" && helpers?.profile && (
        <BottomSheet title="Plates" onClose={close}>
          <PlateCalculatorPanel target={helpers.toward} profile={helpers.profile} unit={unit} />
          <Button label="Done" name="with plates" onPress={close} />
        </BottomSheet>
      )}
      {sheet === "warm-up" && next && helpers && (
        <BottomSheet title="Warm-up" onClose={close}>
          <WarmUpPanel
            target={helpers.toward}
            sets={warmUps}
            unit={unit}
            name={name}
            underWay={helpers.warming}
            onAdd={() => {
              live.warmUp(next, warmUps);
              // It stays on show, as also one of a Superset does.
              live.turnTo(next.exercise.id);
              close();
            }}
            onSkip={() => {
              live.skipWarmUps(next);
              close();
            }}
          />
        </BottomSheet>
      )}
      {removal.asked && (
        <RemoveExerciseSheet exercise={removal.asked} onConfirm={() => removal.confirm(removal.asked!)} onClose={removal.close} />
      )}
      {sheet === "reorder" && <ReorderSheet exercises={active} onReorder={live.reorder} onClose={close} />}
      {sheet === "superset" && next && (
        <SupersetSheet
          exercise={next.exercise}
          active={active}
          onChange={(other) => live.changeSuperset(next.exercise, other)}
          onClose={close}
        />
      )}
      {sheet === "time" && (
        <SessionTimeSheet length={length} since={session.startedAt} setsLeft={left} onChange={live.setMinutes} onClose={close} />
      )}
      {sheet === "finish" && (
        <FinishSheet nothingLogged={view.nothingLogged} setsLeft={left} onFinish={actions.finish} onDiscard={onDiscard} onClose={close} />
      )}
      {demo && <DemoSheet exercise={live.past(demo).details!} visible onClose={() => setDemo(null)} />}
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
                      live.restAgain(currentTime());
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
      {(view.removal || offered) && keyboardHeight === 0 && (
        // Under the buttons in the corners: at the bottom it would lie on what is pressed next.
        <View style={{ top: top + 64 }} className="absolute left-4 right-4 gap-2">
          {view.removal && <Snackbar message={view.removal.message} actionLabel="Undo" onAction={view.removal.undo} />}
          {offered && (
            <Snackbar
              message={offered.message}
              actionLabel="Undo"
              onAction={() => {
                offered.undo();
                setUndoable(null);
              }}
            />
          )}
        </View>
      )}
      {sheets}
    </SafeAreaView>
  );
}
