import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Keyboard, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionExercise } from "../../data/sessions";
import { durationText, spokenDuration } from "../../domain/duration";
import { helperTarget } from "../../domain/helper-target";
import { volumeAheadKg } from "../../domain/live-comparison";
import { platesApply } from "../../domain/plates";
import { restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { warmUpSets } from "../../domain/warm-up";
import { colors, TOUCH_TARGET } from "../../theme";
import { useAppData } from "../AppDataProvider";
import { useReportBug } from "../ReportBugMenu";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";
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
import { RestStage } from "./RestStage";
import { aheadText, Elapsed } from "./SessionProgress";
import { SetSheet } from "./SetSheet";
import { typeInto } from "./setRows";
import { SetStage } from "./SetStage";
import { sessionStoreOf } from "./sessionStore";
import {
  activeOf,
  bringBack,
  comesAfter,
  comparedSetsOf,
  endRest,
  followGuidance,
  guidedSets,
  logRow,
  insertWarmUps,
  leftOf,
  neighboursOf,
  noteAmount,
  noteRir,
  nothingLogged,
  sessionView,
  setBegunAt,
  setsJustDone,
  skipExercises,
  toggleRestPause,
  undoSet,
  type NextSet,
} from "./sessionSteps";
import { Transport, type Turns } from "./Transport";
import { useNow } from "./useNow";
import { useRestRunning } from "./useRestRunning";
import { useSessionActions } from "./useSessionActions";
import { useSettled } from "./useSettled";
import { useSinglePress } from "./useSinglePress";
import { useSwipe } from "./useSwipe";

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

/** Over the set looked at during the rest: the rest itself, which a press goes back to. */
function RestChip({ rest, onOpen }: { rest: Rest; onOpen: () => void }) {
  const paused = rest.pausedAt !== undefined;
  const now = useNow(paused ? null : rest.endsAt);
  const seconds = restRemainingSeconds(restTimerAt(rest, now), now);
  return (
    <PressArea
      testID="rest-chip"
      accessibilityLabel={`Rest ${spokenDuration(seconds)}${paused ? ", paused" : ""}`}
      onPress={onOpen}
      className="flex-row items-center justify-center gap-1.5 rounded-full bg-rest px-4"
    >
      <Icon name={paused ? "pause" : "timer-outline"} size={18} />
      <Text style={{ fontVariant: ["tabular-nums"] }} numberOfLines={1} className="font-strong text-body text-text">
        {durationText(seconds)}
      </Text>
    </PressArea>
  );
}

/** The two buttons in the right corner, with 4 dp between them. */
const CORNER_BUTTONS = 2 * TOUCH_TARGET + 4;

/** The player's sheets, one at a time. */
type Sheet = "set" | "menu" | "plates" | "warm-up" | "reorder" | "finish" | null;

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
  const profile = store.profile();
  const bodyWeightKg = store.bodyWeightKg(session);
  const active = activeOf(session);
  const { rest } = session;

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
  // What was skipped last, while that can be taken back.
  const [skipped, setSkipped] = useState<{ ids: string[]; names: string } | null>(null);
  useEffect(() => {
    if (!skipped) return undefined;
    const id = setTimeout(() => setSkipped(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [skipped]);
  // Pause and Continue take each other's place.
  const held = useSettled(rest?.pausedAt);
  const neighbours = next ? neighboursOf(store, active, drafts, next.exercise) : { previous: null, next: null };
  const leftOut = next ? leftOf(store, active, drafts, next.exercise) : [];
  const skip = (exercises: readonly SessionExercise[]) => {
    // One of a Superset skipped alone leaves the others to be gone on with.
    const alone = leftOut.some((e) => !exercises.includes(e));
    skipExercises(api, exercises, alone ? null : neighbours.next);
    setSkipped({ ids: exercises.map(({ id }) => id), names: exercises.map(exerciseNameOf).join(" + ") });
  };
  const turns: Turns = {
    ...neighbours,
    // Pressed twice, it skips the Exercise that was on show.
    onSkip: leftOut.length > 0 ? () => turned(() => skip(leftOut)) : null,
    onPrevious: () => {
      if (neighbours.previous) store.pick(neighbours.previous.id);
    },
    onNext: () => {
      if (neighbours.next) store.pick(neighbours.next.id);
      else actions.addExercise({ go: true });
    },
  };
  const swipe = useSwipe({
    onUp: onPlan,
    onDown: onMinimise,
    ...(next && { onLeft: turns.onNext, onRight: turns.onPrevious }),
  });

  const log = ({ exercise, table, row }: NextSet) => {
    Keyboard.dismiss();
    logRow(api, sessionId, { exerciseId: exercise.id, table, row }, currentTime());
  };
  const reorder = (ids: string[]) => {
    api.reorderSessionExercises(sessionId, ids);
    store.saved();
  };

  // The set just done, with those of its round, which are asked about while the rest runs, and once nothing is left to do.
  const logged = setsJustDone(store, session, drafts, unit, running);
  const doneLast = logged[0]?.of.exercise;
  const inOrder = [...logged].sort((a, b) => a.row.log.recordedAt - b.row.log.recordedAt);
  const justLogged = logged.length > 0 && (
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
            named={logged.length > 1}
            brief={!last}
            onAmount={(amount) => noteAmount(api, sessionId, exercise, row.log, amount, currentTime())}
            onRir={(rir) => noteRir(api, sessionId, row.log, rir, currentTime())}
            onFollow={(guided) => followGuidance(store, sessionId, of, guided)}
            {...(last && { onUndo: () => undoSet(api, sessionId, exercise, row.log) })}
          />
        );
      })}
    </View>
  );
  const finish = () => {
    if (left > 0 || nothingLogged(session)) setSheet("finish");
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
        comes={comesAfter(active, doneLast, next.exercise)}
        unit={unit}
        turns={turns}
        justLogged={justLogged}
        onDemo={onDemo}
        onPause={() => held(() => toggleRestPause(api, sessionId, currentTime()))}
        onStart={start}
        onPeek={() => setPeeking(rest.startedAt)}
        onAnotherSet={
          doneLast?.status === "active" && doneLast.prescription === null ? { of: doneLast, go: () => store.pick(doneLast.id) } : null
        }
        nothingPlanned={left === 0}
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
        // Nobody planned this set: it may as well be the end. Before the first there is nothing to finish.
        onFinish={left === 0 && !nothingLogged(session) ? finish : null}
        onDone={once(() => settled(() => log(next)))}
        onStart={start}
      />
    );
  } else {
    const nothing = session.exercises.length === 0 && session.cardioLogs.length === 0;
    const skippedAny = session.exercises.some(({ status }) => status === "skipped");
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
              title={skippedAny ? "Nothing left to do" : "All sets logged"}
              message={[`${done} ${done === 1 ? "set" : "sets"}`, ahead && aheadText(ahead, unit)].filter(Boolean).join(" · ")}
            />
          )}
        </View>
        {justLogged}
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
  // As in the set table: plates need a bar the Gym Profile has, and warm-ups an external-weight Exercise not yet begun.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && next !== null && next.exercise.loadType === "external" && next.exercise.setLogs.length === 0;
  const target = next && helperTarget(next.row.load, unit, next.exercise.prescription?.loadKg ?? null);
  const warmUps = sheet === "warm-up" && profile && details && target?.kind === "load" ? warmUpSets(profile, details, target, unit) : [];
  const sheets = (
    <>
      {sheet === "set" && next && (
        <SetSheet
          exercise={next.exercise}
          number={next.row.number}
          setType={next.row.setType}
          side={next.row.side}
          rir={next.row.rir}
          note={next.row.note}
          load={{ kg: next.row.entry.loadKg, bodyWeightKg, unit }}
          onChange={(changes) => store.setDraft(sessionId, next.exercise.id, typeInto(next.table, next.row.key, changes))}
          remove={null}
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
            onInsert={() => {
              insertWarmUps(api, sessionId, next.exercise, warmUps, currentTime());
              close();
            }}
          />
        </BottomSheet>
      )}
      {sheet === "reorder" && <ReorderSheet exercises={active} onReorder={reorder} onClose={close} />}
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
            <View pointerEvents="box-none" style={{ width: chip ? TOUCH_TARGET : CORNER_BUTTONS }} className="flex-row">
              <RoundButton icon="chevron-down" accessibilityLabel="Minimise Session" onPress={onMinimise} />
            </View>
            <View pointerEvents="box-none" className="flex-1 items-center">
              {chip ? (
                <RestChip rest={chip} onOpen={() => setPeeking(null)} />
              ) : (
                <View className="items-center rounded-control bg-bg/70 px-2.5 py-1">
                  <Text accessibilityRole="header" numberOfLines={1} className="font-strong text-caption text-text">
                    {session.title}
                  </Text>
                  <Elapsed since={session.startedAt} beat={rest?.endsAt ?? session.startedAt} />
                </View>
              )}
            </View>
            <View pointerEvents="box-none" style={{ width: CORNER_BUTTONS }} className="flex-row justify-between">
              <RoundButton icon="playlist-check" accessibilityLabel="Whole plan" onPress={onPlan} />
              <RoundButton icon="dots-vertical" accessibilityLabel="More options" onPress={() => setSheet("menu")} />
            </View>
          </View>
        </View>
      )}
      {skipped && keyboardHeight === 0 && (
        // Under the buttons in the corners: at the bottom it would lie on what is pressed next.
        <View style={{ top: top + 64 }} className="absolute left-4 right-4">
          <Snackbar
            message={`Skipped ${skipped.names}`}
            actionLabel="Undo"
            onAction={() => {
              bringBack(api, skipped.ids);
              setSkipped(null);
            }}
          />
        </View>
      )}
      {sheets}
    </SafeAreaView>
  );
}
