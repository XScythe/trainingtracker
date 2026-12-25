import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Keyboard, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionExercise } from "../../data/sessions";
import { durationText, spokenDuration } from "../../domain/duration";
import { helperTarget } from "../../domain/helper-target";
import { volumeAheadKg } from "../../domain/live-comparison";
import { platesApply } from "../../domain/plates";
import { restOverSeconds, restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { SIDES } from "../../domain/set-log";
import { warmUpSets } from "../../domain/warm-up";
import { colors } from "../../theme";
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
import { useKeyboardHeight } from "../useKeyboardHeight";
import { ExerciseMenu } from "./ExerciseMenu";
import { FinishSheet } from "./FinishSheet";
import { ReorderSheet } from "./ReorderSheet";
import { RestStage } from "./RestStage";
import { aheadText, Elapsed } from "./SessionProgress";
import { SetSheet } from "./SetSheet";
import { typeInto } from "./setRows";
import { SetStage } from "./SetStage";
import { sessionStoreOf } from "./sessionStore";
import {
  activeOf,
  comparedSetsOf,
  endRest,
  followGuidance,
  guidedSets,
  logRow,
  logSet,
  moveRest,
  noteRir,
  sessionView,
  undoSet,
  type NextSet,
} from "./sessionSteps";
import { useNow } from "./useNow";
import { useRestRunning } from "./useRestRunning";
import { useSessionActions } from "./useSessionActions";
import { useSettled } from "./useSettled";
import { useSinglePress } from "./useSinglePress";
import { useSwipe } from "./useSwipe";

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

/** Beside the set on show: the rest it is looked at during, which a press goes back to, or the time since it was over. */
function RestChip({ rest, onOpen }: { rest: Rest; onOpen: () => void }) {
  const now = useNow(rest.endsAt);
  const timer = restTimerAt(rest, now);
  const running = timer.status === "running";
  const seconds = running ? restRemainingSeconds(timer, now) : restOverSeconds(timer, now);
  return (
    <PressArea
      testID="rest-chip"
      accessibilityLabel={running ? `Rest ${spokenDuration(seconds)}` : `Rest over for ${spokenDuration(seconds)}`}
      onPress={running ? onOpen : undefined}
      className="shrink justify-center rounded-full bg-tonal px-4"
    >
      <Text style={{ fontVariant: ["tabular-nums"] }} numberOfLines={1} className="font-strong text-body text-on-tonal">
        {`Rest ${running ? "" : "+"}${durationText(seconds)}`}
      </Text>
    </PressArea>
  );
}

/** The player's sheets, one at a time. */
type Sheet = "set" | "menu" | "plates" | "warm-up" | "reorder" | "finish" | null;

/**
 * The Session as a player: the set to do fills the screen, and once it is logged the rest does, by itself, until it is over or the
 * next set is started. The whole plan is a swipe up away, and a swipe down leaves the Session running under the rest of the app.
 */
export function Player({ sessionId, onPlan, onMinimise }: { sessionId: string; onPlan: () => void; onMinimise: () => void }) {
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
  const settled = useSettled(resting);
  const swipe = useSwipe({ onUp: onPlan, onDown: onMinimise });

  const log = ({ exercise, table, row }: NextSet) => {
    Keyboard.dismiss();
    logRow(api, sessionId, { exerciseId: exercise.id, table, row }, currentTime());
  };
  const reorder = (ids: string[]) => {
    api.reorderSessionExercises(sessionId, ids);
    store.saved();
  };

  let stage: ReactNode;
  if (resting) {
    stage = (
      <RestStage
        rest={rest}
        view={view}
        next={next}
        pastOf={store.past}
        session={{ sessionId, startedAt: session.startedAt, bodyWeightKg }}
        unit={unit}
        onAdjust={(seconds) => moveRest(api, sessionId, seconds, currentTime())}
        onStart={() => settled(() => endRest(api, sessionId))}
        onPeek={() => setPeeking(rest.startedAt)}
        onRir={(logged, rir) => noteRir(api, sessionId, logged, rir, currentTime())}
        guide={(of, row) => guidedSets(store, of, row, unit)}
        onFollow={(of, guided) => followGuidance(store, sessionId, of, guided)}
        onUndo={(exercise, logged) => undoSet(api, sessionId, exercise, logged)}
      />
    );
  } else if (next) {
    stage = (
      <SetStage
        sessionId={sessionId}
        next={next}
        unit={unit}
        bodyWeightKg={bodyWeightKg}
        onOptions={() => setSheet("set")}
        onLog={once(() => settled(() => log(next)))}
      />
    );
  } else {
    const nothing = active.length === 0 && session.cardioLogs.length === 0;
    const ahead = volumeAheadKg(comparedSetsOf(view.exercises), bodyWeightKg);
    stage = (
      <View className="flex-1 px-4 pb-4">
        <View className="flex-1 justify-center">
          {nothing ? (
            <EmptyState icon="dumbbell" title="No Exercises yet" message="Add the first one to start." />
          ) : (
            <EmptyState
              icon="check"
              title="All sets logged"
              message={[`${done} ${done === 1 ? "set" : "sets"}`, ahead && aheadText(ahead, unit)].filter(Boolean).join(" · ")}
            />
          )}
        </View>
        <View className="gap-2">
          <Button label="Add cardio" onPress={actions.addCardio} />
          {!nothing && <Button label="Add Exercise" onPress={actions.addExercise} />}
          {nothing ? (
            <Button variant="primary" size="large" label="Add Exercise" onPress={actions.addExercise} />
          ) : (
            <Button variant="primary" size="large" label="Finish Session" onPress={once(actions.finish)} />
          )}
        </View>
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
              onSkip: () => {
                api.skipSessionExercise(next.exercise.id);
                store.saved();
              },
            }
          }
          onClose={close}
        >
          {next && (
            <ListRow
              chevron={false}
              title="Finish Session"
              onPress={() => {
                if (left > 0) setSheet("finish");
                else actions.finish();
              }}
            />
          )}
          <ListRow
            chevron={false}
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
              for (const { loadKg, reps } of warmUps) {
                for (const side of next.exercise.unilateral ? SIDES : [null]) {
                  const set = { setType: "warm-up", measure: "reps", amount: reps, loadKg, rir: null, side } as const;
                  logSet(api, sessionId, next.exercise.id, set, currentTime());
                }
              }
              close();
            }}
          />
        </BottomSheet>
      )}
      {sheet === "reorder" && <ReorderSheet exercises={active} onReorder={reorder} onClose={close} />}
      {sheet === "finish" && <FinishSheet setsLeft={left} onFinish={actions.finish} onClose={close} />}
      {demo && <DemoSheet exercise={store.past(demo).details!} visible onClose={() => setDemo(null)} />}
    </>
  );

  return (
    <SafeAreaView
      edges={["right", "bottom", "left"]}
      // The keyboard's height is measured from above the bottom inset, as in `Screen`.
      style={{ flex: 1, backgroundColor: colors.bg, paddingBottom: keyboardHeight }}
    >
      {/* The sheets stay outside: a touch in one is heard by what they are drawn in. */}
      <View testID="player" className="flex-1" {...swipe}>
        {stage}
      </View>
      {keyboardHeight === 0 && (
        <View pointerEvents="box-none" style={{ top }} className="absolute left-0 right-0">
          <View pointerEvents="box-none" className="flex-row items-center justify-between gap-2 px-4 pt-2">
            <RoundButton icon="chevron-down" accessibilityLabel="Minimise Session" onPress={onMinimise} />
            {rest && !resting && next ? (
              <RestChip rest={rest} onOpen={() => setPeeking(null)} />
            ) : (
              <View className="shrink items-center rounded-control bg-bg/70 px-3 py-1">
                <Text accessibilityRole="header" numberOfLines={1} className="font-strong text-caption text-text">
                  {session.title}
                </Text>
                <Elapsed since={session.startedAt} beat={rest?.endsAt ?? session.startedAt} />
              </View>
            )}
            <View className="flex-row gap-2">
              <RoundButton icon="playlist-check" accessibilityLabel="Whole plan" onPress={onPlan} />
              <RoundButton icon="dots-vertical" accessibilityLabel="More options" onPress={() => setSheet("menu")} />
            </View>
          </View>
        </View>
      )}
      {sheets}
    </SafeAreaView>
  );
}
