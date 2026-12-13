import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, ScrollView, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { PreviousPerformance, PreviousSet, SessionExercise, SetLogEntry } from "../data/sessions";
import type { GymProfile } from "../domain/gym-profile";
import { isHardSet } from "../domain/progression";
import { SIDES, setLogProblems, type Side } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import {
  REST_ADJUSTMENT_SECONDS,
  adjustRest,
  restAfterSet,
  restEndsAt,
  restRemainingSeconds,
  restTimerAt,
  settleRest,
  skipRest,
  type RestTimer,
} from "../domain/rest-timer";
import { moveBlock, moveWithinSuperset, restAppliesAfter, slotBlocks } from "../domain/superset";
import { distanceUnitFor, formatWeight, type WeightUnit } from "../domain/units";
import { bodyWeightLoadKg } from "../domain/effective-load";
import type { LoadType } from "../domain/exercise-enrichment";
import { helperTarget } from "../domain/helper-target";
import { platesApply } from "../domain/plates";
import { warmUpSets } from "../domain/warm-up";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { alertRestOver, canAlertOnTime, cancelRestEnd, requestExactAlarmAccess, scheduleRestEnd } from "../notifications/rest-notification";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "./SessionHelpers";
import { EMPTY_DRAFT, SetFields, setLogEntryOf, setLogText, suggestedAmountText, type SetDraft } from "./SetLogForm";
import { prescriptionSummary, restText } from "./SetPrescriptionForm";
import { cardioLogText } from "./sessionFormat";

/** The clock, read when the user acts or a tick fires, never while rendering. */
const currentTime = () => Date.now();

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

/** The side a unilateral Exercise's next set is done on: the other one. */
const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left" };

const NOT_PERFORMED_LABEL = { skipped: "Skipped", swapped: "Swapped out" } as const;

/**
 * A previous set as the user reads it beside the one they are doing, e.g. "Previous: 60 kg × 8 reps · RIR 2". It reads as it was
 * recorded, under the Load Type it was performed with, even when the Exercise's Load Type has been corrected since.
 */
function previousSetText(previous: PreviousSet | undefined, unit: WeightUnit): string {
  if (!previous) return "Previous: —";
  const parts = [setLogText(previous, previous.loadType, unit).split(" · ")[0]];
  if (previous.setType !== "working") parts.push(previous.setType);
  if (previous.rir !== null) parts.push(`RIR ${previous.rir}`);
  return `Previous: ${parts.join(" · ")}`;
}

/** The entry a set starts from before anything is typed: the Progression Suggestion's load and amount, else blank. */
function suggestedDraft(suggestion: { amount: number; loadKg: number | null } | null, measure: Measure, unit: WeightUnit): SetDraft {
  return {
    ...EMPTY_DRAFT,
    load: suggestion?.loadKg == null ? "" : formatWeight(suggestion.loadKg, unit),
    amount: suggestedAmountText(suggestion, measure, unit),
  };
}

/**
 * What a bodyweight or assisted set effectively moves, under the load as entered; nothing for another Load Type or without a
 * Weigh-in. Shown only: a Set Log keeps what was entered.
 */
function EffectiveLoad({
  testID,
  loadType,
  loadKg,
  bodyWeightKg,
  unit,
}: {
  testID: "effective-load" | "entry-effective-load";
  loadType: LoadType;
  loadKg: number | null;
  bodyWeightKg: number | null;
  unit: WeightUnit;
}) {
  const effectiveKg = bodyWeightLoadKg(loadType, loadKg, bodyWeightKg);
  if (effectiveKg === null) return null;
  return (
    <Text testID={testID} className="mr-3 font-body text-caption text-text-muted">
      {`Effective load: ${formatWeight(effectiveKg, unit)} ${unit}`}
    </Text>
  );
}

/**
 * One Exercise of the Session: its Set Prescription, the Set Logs recorded so far, and the entry for
 * the next set, which is pre-filled from the Progression Suggestion and goes back to it after each set is recorded, so each
 * Working set is one tap; without a suggestion it keeps its load and amount so a repeat set is one tap. Its RIR is kept, and its
 * Set Type goes back to Working, so a warm-up, drop or failure set is chosen for each set it applies to.
 * The entry is the Session's, kept by Session Exercise, so skipping or moving another Exercise, which
 * can take this one out of a Superset or into a different place in the screen, never clears it.
 * Its helpers open in place: the Exercise's demo sheet, the plate calculator for an Exercise loaded on a bar the
 * Gym Profile has, and suggested warm-ups for an external-weight Exercise before its first set; a unilateral
 * Exercise's are done on each side, so each step is inserted as a left and a right Set Log.
 */
function SessionExerciseCard({
  exercise,
  details,
  profile,
  unit,
  bodyWeightKg,
  showRest,
  draft,
  onDraft,
  onRecord,
  changes,
}: {
  exercise: SessionExercise;
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  /** The active Gym Profile; null when none is active. */
  profile: GymProfile | null;
  unit: WeightUnit;
  /** The body weight on the Session's day; null before the first Weigh-in. */
  bodyWeightKg: number | null;
  showRest: boolean;
  /** The entry as typed so far; absent until the user types, when it starts from the suggestion. */
  draft?: SetDraft | undefined;
  onDraft: (changes: Partial<SetDraft>) => void;
  onRecord: (entry: SetLogEntry) => void;
  /** Swap, skip and move, for an unfinished Session; null when the plan can no longer change. */
  changes: {
    onSwap: () => void;
    onSkip: () => void;
    /** Where the Exercise goes by one place up or down, as the new order of the active Exercises; null at the ends. */
    moveTo: (by: -1 | 1) => string[] | null;
    onMove: (orderedIds: string[]) => void;
  } | null;
}) {
  const name = nameOf(exercise);
  const api = useAppData();
  // Derived from history when the Exercise appears, never stored. Past Sessions are edited from History, which this screen is not
  // beneath, so it appears again, and derives again, after any such edit.
  const [previous] = useState<PreviousPerformance | null>(() => api.getPreviousPerformance(exercise.id));
  const [suggestion] = useState(() => api.getProgressionSuggestion(exercise.id));
  const suggestedLoad = suggestion?.loadKg == null ? "" : formatWeight(suggestion.loadKg, unit);
  const { load, amount, setType, rir, side } = draft ?? suggestedDraft(suggestion, exercise.measure, unit);
  // Every change writes the whole entry, so a field the user left alone keeps the value it shows, pre-filled or not.
  const edit = (next: Partial<SetDraft>) => onDraft({ load, amount, setType, rir, side, ...next });
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  // An untouched pre-filled load records the kg it was suggested in, not its rounded display.
  const entry = setLogEntryOf(
    { load, amount, setType, rir, side },
    exercise.loadType,
    exercise.measure,
    unit,
    suggestion?.loadKg ?? null,
    exercise.unilateral,
  );
  const problems = setLogProblems(
    { ...entry, side: entry.side ?? null, measure: exercise.measure },
    exercise.loadType,
    exercise.unilateral,
    distanceUnitFor(unit),
  );
  // Each set lines up with the previous Session's Hard Set at the same position among Hard Sets.
  const previousHardSets = previous?.sets ?? [];
  const hardIndex = (i: number) => exercise.setLogs.slice(0, i).filter(isHardSet).length;
  const hardSetsDone = exercise.setLogs.filter(isHardSet).length;
  // Plates need a bar the Gym Profile has; warm-ups an external-weight Exercise, offered while the Session has no sets for it.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && exercise.loadType === "external" && exercise.setLogs.length === 0;
  const toggleHelper = (h: "plates" | "warm-up") => setHelper(helper === h ? null : h);
  // The load being entered is what the helpers work toward; while the field is blank, the Set Prescription's target load.
  const target = helperTarget(load, unit, exercise.prescription?.loadKg ?? null);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps = helper === "warm-up" && profile && details && target.kind === "load" ? warmUpSets(profile, details, target, unit) : [];

  return (
    <View className="border-b border-gray-200 py-3">
      <Text testID="session-exercise-name" className="text-base font-bold">
        {name}
      </Text>
      {exercise.prescription && (
        <Text className="text-sm text-gray-600">
          {prescriptionSummary(
            { ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType },
            unit,
            showRest,
            unit,
          )}
        </Text>
      )}
      {exercise.setLogs.map((log, i) => (
        <View key={log.id} className="flex-row flex-wrap items-baseline">
          <Text testID="set-log" className="mr-3 text-base">
            {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
          </Text>
          <EffectiveLoad testID="effective-load" loadType={exercise.loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
          {previous && isHardSet(log) && (
            <Text testID="previous-set" className="text-sm text-gray-600">
              {previousSetText(previousHardSets[hardIndex(i)], unit)}
            </Text>
          )}
        </View>
      ))}
      {previous && (
        <Text testID="previous-set" className="mt-1 text-sm text-gray-600">
          {previousSetText(previousHardSets[hardSetsDone], unit)}
        </Text>
      )}
      <View className="flex-row flex-wrap">
        {details && <Action label="Demo" name={name} onPress={() => setDemoOpen(true)} />}
        {hasPlates && <Action label="Plates" name={name} onPress={() => toggleHelper("plates")} />}
        {canWarmUp && <Action label="Warm-up" name={name} onPress={() => toggleHelper("warm-up")} />}
      </View>
      {profile && hasPlates && helper === "plates" && <PlateCalculatorPanel target={target} profile={profile} unit={unit} />}
      {canWarmUp && helper === "warm-up" && (
        <WarmUpPanel
          target={target}
          sets={warmUps}
          unit={unit}
          name={name}
          onInsert={() => {
            for (const { loadKg: warmUpKg, reps } of warmUps) {
              for (const warmUpSide of exercise.unilateral ? SIDES : [null]) {
                onRecord({ setType: "warm-up", amount: reps, loadKg: warmUpKg, rir: null, side: warmUpSide });
              }
            }
            setHelper(null);
          }}
        />
      )}
      {details && <DemoSheet exercise={details} visible={demoOpen} onClose={() => setDemoOpen(false)} />}
      <SetFields
        name={name}
        loadType={exercise.loadType}
        measure={exercise.measure}
        unit={unit}
        unilateral={exercise.unilateral}
        draft={{ load, amount, setType, rir, side }}
        problems={problems}
        onChange={edit}
      />
      <EffectiveLoad
        testID="entry-effective-load"
        loadType={exercise.loadType}
        loadKg={entry.loadKg}
        bodyWeightKg={bodyWeightKg}
        unit={unit}
      />
      <Action
        label="Record set"
        name={name}
        disabled={problems.length > 0}
        onPress={() => {
          onRecord(entry);
          // The next set starts from the suggestion again, whatever this one was changed to (a warm-up's lighter load, a drop set's).
          // A unilateral Exercise's next set is the other side's.
          edit({
            setType: "working",
            ...(suggestion ? { load: suggestedLoad, amount: suggestedAmountText(suggestion, exercise.measure, unit) } : {}),
            ...(side !== null && { side: OTHER_SIDE[side] }),
          });
        }}
      />
      {changes && (
        <View className="flex-row flex-wrap">
          <Action label="Swap" name={name} onPress={changes.onSwap} />
          <Action label="Skip" name={name} onPress={changes.onSkip} />
          <Action label="Move up" name={name} disabled={changes.moveTo(-1) === null} onPress={() => changes.onMove(changes.moveTo(-1)!)} />
          <Action label="Move down" name={name} disabled={changes.moveTo(1) === null} onPress={() => changes.onMove(changes.moveTo(1)!)} />
        </View>
      )}
    </View>
  );
}

/** An Exercise skipped or swapped away: kept in the Session with the sets already recorded on it. */
function NotPerformedExercise({
  exercise,
  unit,
  bodyWeightKg,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: number | null;
}) {
  return (
    <View className="border-b border-gray-200 py-2">
      <Text className="text-sm text-gray-600">{NOT_PERFORMED_LABEL[exercise.status as keyof typeof NOT_PERFORMED_LABEL]}</Text>
      <Text testID="not-performed-name" className="text-base">
        {nameOf(exercise)}
      </Text>
      {exercise.setLogs.map((log, i) => (
        <View key={log.id} className="flex-row flex-wrap items-baseline">
          <Text testID="not-performed-set-log" className="mr-3 text-base">
            {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
          </Text>
          <EffectiveLoad testID="effective-load" loadType={exercise.loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
        </View>
      ))}
    </View>
  );
}

/**
 * The Rest Timer's countdown with its controls: add or subtract 15 seconds, or skip. The controls wrap below
 * the countdown, so all stay on a narrow screen. While `alertMayBeLate`, a running rest says so and offers the
 * system setting that fixes it.
 */
function RestTimerPanel({
  timer,
  now,
  alertMayBeLate,
  onAdjust,
  onSkip,
}: {
  timer: RestTimer;
  now: number;
  alertMayBeLate: boolean;
  onAdjust: (seconds: number) => void;
  onSkip: () => void;
}) {
  if (timer.status === "idle") return null;
  return (
    <View className="border-b border-gray-300 bg-surface px-4 py-2">
      <Text testID="rest-timer" className="text-xl font-bold text-text">
        {timer.status === "running" ? `Rest ${restText(restRemainingSeconds(timer, now))}` : "Rest over"}
      </Text>
      <View testID="rest-timer-controls" className="flex-row flex-wrap">
        {timer.status === "running" && (
          <>
            <Action label="Subtract 15 seconds" onPress={() => onAdjust(-REST_ADJUSTMENT_SECONDS)} />
            <Action label="Add 15 seconds" onPress={() => onAdjust(REST_ADJUSTMENT_SECONDS)} />
          </>
        )}
        <Action label="Skip rest" onPress={onSkip} />
      </View>
      {timer.status === "running" && alertMayBeLate && (
        <View>
          <Text className="text-sm text-amber-700">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <View className="flex-row flex-wrap">
            <Action label="Allow exact alarms" onPress={() => void requestExactAlarmAccess()} />
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * The live Session: its Exercises in order, Supersets grouped, each with its Set Logs and the entry for
 * the next set. Every Set Log is saved the moment it is recorded; finishing stamps the end time.
 */
export function SessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  const refresh = () => setSession(api.getSession(sessionId)!);
  // The Rest Timer lives by timestamps: what is stored is when the rest ends, so reopening is exact.
  const [timer, setTimer] = useState(() => restTimerAt(session.restEndsAt, currentTime()));
  const [now, setNow] = useState(() => currentTime());
  const changeTimer = (next: RestTimer) => {
    setTimer(next);
    setNow(currentTime());
    api.setRestEndsAt(sessionId, restEndsAt(next));
    if (next.status === "running") void scheduleRestEnd(next.endsAt);
    // Only subtracting hands over a done timer: the rest is completed now, so it is announced now.
    else if (next.status === "done") void alertRestOver();
    else void cancelRestEnd();
  };
  const adjustTimer = (seconds: number) => {
    const at = currentTime();
    const current = settleRest(timer, at);
    // A rest that ended since the last tick has had its notification: nothing is left to adjust or announce.
    if (current.status === "running") changeTimer(adjustRest(current, seconds, at));
    else setTimer(current);
  };
  useEffect(() => {
    if (timer.status !== "running") return;
    const id = setInterval(() => {
      const current = currentTime();
      setNow(current);
      setTimer((t) => settleRest(t, current));
    }, 500);
    return () => clearInterval(id);
  }, [timer.status]);
  // A rest still running when the screen opens keeps its notification, even if the system dropped it.
  const [resumedEndsAt] = useState(() => (timer.status === "running" ? timer.endsAt : null));
  useEffect(() => {
    if (resumedEndsAt !== null) void scheduleRestEnd(resumedEndsAt);
  }, [resumedEndsAt]);
  // Whether the running rest's alert can be late. Read again on return to the app, where the access may have
  // changed in the system settings; once allowed, the pending alert is set again so that it is exact.
  const [alertMayBeLate, setAlertMayBeLate] = useState(false);
  useEffect(() => {
    if (timer.status !== "running") return;
    let wasLate = false;
    const check = async () => {
      const onTime = await canAlertOnTime();
      setAlertMayBeLate(!onTime);
      const endsAt = api.getSession(sessionId)?.restEndsAt ?? 0;
      if (onTime && wasLate && endsAt > currentTime()) void scheduleRestEnd(endsAt);
      wasLate = !onTime;
    };
    void check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => subscription.remove();
  }, [timer.status, api, sessionId]);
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

  const moveSuperset = (slotId: string, by: -1 | 1) => {
    const order = moveBlock(active, slotId, by);
    if (order !== null) reorder(order);
  };

  const card = (exercise: SessionExercise) => {
    // In a Superset, Move up and Move down reorder within it; a single Exercise moves past whole blocks.
    const inSuperset = slotBlocks(active).some((b) => b.kind === "superset" && b.slots.some((e) => e.id === exercise.id));
    return (
      <SessionExerciseCard
        key={exercise.id}
        exercise={exercise}
        details={api.getExercise(exercise.exerciseId)}
        profile={profile}
        unit={unit}
        bodyWeightKg={bodyWeightKg}
        showRest={restAppliesAfter(active, exercise.id)}
        draft={drafts[exercise.id]}
        onDraft={(changes) =>
          setDrafts((all) => ({
            ...all,
            [exercise.id]: { ...(all[exercise.id] ?? EMPTY_DRAFT), ...changes },
          }))
        }
        onRecord={(entry) => {
          api.recordSetLog(exercise.id, entry);
          refresh();
          const next = restAfterSet(
            timer,
            active,
            exercise.id,
            exercise.prescription?.restSeconds ?? null,
            api.getDefaultRestSeconds(),
            currentTime(),
          );
          if (next !== timer) changeTimer(next);
        }}
        changes={
          unfinished
            ? {
                onSwap: () => router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: exercise.id } }),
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
    );
  };

  return (
    <View className="flex-1 bg-white">
      {unfinished && (
        <RestTimerPanel
          timer={timer}
          now={now}
          alertMayBeLate={alertMayBeLate}
          onAdjust={adjustTimer}
          onSkip={() => changeTimer(skipRest(timer))}
        />
      )}
      <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
        <Text className="text-lg font-bold">{session.title}</Text>
        {active.length === 0 && notPerformed.length === 0 && <Text className="py-3 text-gray-600">No Exercises yet.</Text>}
        {slotBlocks(active).map((block) =>
          block.kind === "slot" ? (
            card(block.slot)
          ) : (
            <View
              key={block.supersetId}
              testID="superset"
              accessibilityLabel={`Superset ${block.slots.map(nameOf).join(" + ")}`}
              className="my-2 border-l-4 border-blue-700 pl-3"
            >
              <Text className="pt-2 text-sm font-bold text-blue-700">Superset</Text>
              {block.slots.map(card)}
              {unfinished && (
                <View className="flex-row flex-wrap">
                  <Action
                    label="Move Superset up"
                    name={block.slots.map(nameOf).join(" + ")}
                    disabled={moveBlock(active, block.slots[0].id, -1) === null}
                    onPress={() => moveSuperset(block.slots[0].id, -1)}
                  />
                  <Action
                    label="Move Superset down"
                    name={block.slots.map(nameOf).join(" + ")}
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
          <Text key={log.id} testID="cardio-log" className="border-b border-gray-200 py-3 text-base">
            {cardioLogText(log, unit)}
          </Text>
        ))}
        {unfinished && (
          <View className="flex-row flex-wrap py-4">
            <Action
              label="Add Exercise"
              onPress={() => router.push({ pathname: "/sessions/[id]/add-exercise", params: { id: sessionId } })}
            />
            <Action label="Add cardio" onPress={() => router.push({ pathname: "/sessions/[id]/add-cardio", params: { id: sessionId } })} />
            <Action
              label="Finish Session"
              onPress={() => {
                api.finishSession(sessionId);
                void cancelRestEnd();
                router.replace({ pathname: "/sessions/[id]/report", params: { id: sessionId } });
              }}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}
