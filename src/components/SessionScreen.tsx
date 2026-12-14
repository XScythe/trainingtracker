import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { PreviousPerformance, PreviousSet, SessionExercise, SetLogEntry } from "../data/sessions";
import type { ProgressionSuggestion } from "../domain/progression";
import type { GymProfile } from "../domain/gym-profile";
import { isHardSet } from "../domain/progression";
import { expectedExercise } from "../domain/set-sequence";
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
import { useAppData } from "./AppDataProvider";
import { alertRestOver, canAlertOnTime, cancelRestEnd, requestExactAlarmAccess, scheduleRestEnd } from "../notifications/rest-notification";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "./SessionHelpers";
import { EMPTY_DRAFT, SetFields, loadAndAmountText, setLogEntryOf, setLogText, suggestedAmountText, type SetDraft } from "./SetLogForm";
import { prescriptionSummary, restText } from "./SetPrescriptionForm";
import { cardioLogText } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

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
    <Text testID={testID} className="font-body text-caption text-text-muted">
      {`Effective load: ${formatWeight(effectiveKg, unit)} ${unit}`}
    </Text>
  );
}

/**
 * The next set of a Session Exercise: its entry as typed, or pre-filled from the Progression Suggestion; the Set Log that
 * entry stands for and why it cannot be saved yet; and the entry the set after it starts from. That one goes back to the
 * suggestion, whatever this one was changed to (a warm-up's lighter load, a drop set's), so each Working set is one tap;
 * without a suggestion it keeps its load and amount so a repeat set is one tap. Its RIR is kept, its Set Type goes back to
 * Working, so a warm-up, drop or failure set is chosen for each set it applies to, and a unilateral Exercise's is the other
 * side's.
 */
function nextSet(exercise: SessionExercise, suggestion: ProgressionSuggestion | null, typed: SetDraft | undefined, unit: WeightUnit) {
  const draft = typed ?? suggestedDraft(suggestion, exercise.measure, unit);
  // An untouched pre-filled load records the kg it was suggested in, not its rounded display.
  const entry = setLogEntryOf(draft, exercise.loadType, exercise.measure, unit, suggestion?.loadKg ?? null, exercise.unilateral);
  const problems = setLogProblems(
    { ...entry, side: entry.side ?? null, measure: exercise.measure },
    exercise.loadType,
    exercise.unilateral,
    distanceUnitFor(unit),
  );
  const { load, amount } = suggestion ? suggestedDraft(suggestion, exercise.measure, unit) : draft;
  const following: SetDraft = { ...draft, load, amount, setType: "working", side: draft.side && OTHER_SIDE[draft.side] };
  return { draft, entry, problems, following };
}

/**
 * Logs the next set of the current Exercise: the screen's one accent action, at the bottom in thumb reach.
 * Keyed by Session Exercise, so the suggestion is that Exercise's.
 */
function LogSet({
  exercise,
  unit,
  draft,
  onDraft,
  onRecord,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  draft?: SetDraft | undefined;
  onDraft: (changes: Partial<SetDraft>) => void;
  onRecord: (entry: SetLogEntry) => void;
}) {
  const api = useAppData();
  const [suggestion] = useState(() => api.getProgressionSuggestion(exercise.id));
  const { entry, problems, following } = nextSet(exercise, suggestion, draft, unit);
  return (
    <Button
      variant="primary"
      size="large"
      label="Record set"
      name={nameOf(exercise)}
      disabled={problems.length > 0}
      onPress={() => {
        onRecord(entry);
        onDraft(following);
      }}
    />
  );
}

/** What to beat and what to aim for, beside one set: the previous performance and the Progression Suggestion. */
function Targets({
  previous,
  suggested,
  unit,
}: {
  /** Absent when the Exercise has no previous performance; its set at this position may be too. */
  previous: { set: PreviousSet | undefined } | null;
  suggested: string | null;
  unit: WeightUnit;
}) {
  return (
    <>
      {previous && (
        <Text testID="previous-set" className="font-body text-caption text-text-muted">
          {previousSetText(previous.set, unit)}
        </Text>
      )}
      {suggested && (
        <Text testID="suggested-set" className="font-body text-caption text-text-muted">
          {suggested}
        </Text>
      )}
    </>
  );
}

/**
 * One Exercise of the Session: its Set Prescription, the Set Logs recorded so far, and the entry for
 * the next set, which the footer's button logs while this is the current Exercise.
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
  choice,
  draft,
  onDraft,
  onUse,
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
  /** Whether this is the Exercise the next set is logged on; null when the button is on it and there is no other. */
  choice: { current: boolean } | null;
  /** The entry as typed so far; absent until the user types, when it starts from the suggestion. */
  draft?: SetDraft | undefined;
  onDraft: (changes: Partial<SetDraft>) => void;
  /** The user chose this Exercise or changed the entry of its next set. */
  onUse: () => void;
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
  const { draft: shown, entry, problems } = nextSet(exercise, suggestion, draft, unit);
  // Every change writes the whole entry, so a field the user left alone keeps the value it shows, pre-filled or not.
  // Only a change takes the log-set button: pressing what is already chosen does not.
  const edit = (next: Partial<SetDraft>) => {
    if (Object.entries(next).some(([field, value]) => shown[field as keyof SetDraft] !== value)) onUse();
    onDraft({ ...shown, ...next });
  };
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  // Each set lines up with the previous Session's Hard Set at the same position among Hard Sets.
  const previousHardSets = previous?.sets ?? [];
  const hardIndex = (i: number) => exercise.setLogs.slice(0, i).filter(isHardSet).length;
  const previousAt = (i: number) => previous && { set: previousHardSets[i] };
  const hardSetsDone = exercise.setLogs.filter(isHardSet).length;
  const suggested = suggestion && `Suggested: ${loadAndAmountText(suggestion, exercise.measure, exercise.loadType, unit)}`;
  // Plates need a bar the Gym Profile has; warm-ups an external-weight Exercise, offered while the Session has no sets for it.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && exercise.loadType === "external" && exercise.setLogs.length === 0;
  const toggleHelper = (h: "plates" | "warm-up") => setHelper(helper === h ? null : h);
  // The load being entered is what the helpers work toward; while the field is blank, the Set Prescription's target load.
  const target = helperTarget(shown.load, unit, exercise.prescription?.loadKg ?? null);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps = helper === "warm-up" && profile && details && target.kind === "load" ? warmUpSets(profile, details, target, unit) : [];

  return (
    <Card>
      <SectionHeader
        testID="session-exercise-name"
        title={name}
        action={choice && <Chip label="Log next" name={name} selected={choice.current} onPress={onUse} />}
      />
      {exercise.prescription && (
        <Text className="font-body text-caption text-text-muted">
          {prescriptionSummary(
            { ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType },
            unit,
            showRest,
            unit,
          )}
        </Text>
      )}
      {exercise.setLogs.map((log, i) => (
        <View key={log.id} className="flex-row flex-wrap items-baseline gap-x-3">
          <Text testID="set-log" className="font-strong text-body text-text">
            {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
          </Text>
          <EffectiveLoad testID="effective-load" loadType={exercise.loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
          {isHardSet(log) && <Targets previous={previousAt(hardIndex(i))} suggested={suggested} unit={unit} />}
        </View>
      ))}
      {(previous || suggested) && (
        <View className="flex-row flex-wrap items-baseline gap-x-3">
          <Targets previous={previousAt(hardSetsDone)} suggested={suggested} unit={unit} />
        </View>
      )}
      <SetFields
        name={name}
        loadType={exercise.loadType}
        measure={exercise.measure}
        unit={unit}
        unilateral={exercise.unilateral}
        draft={shown}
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
      <View className="flex-row flex-wrap gap-2">
        {details && <Button label="Demo" name={name} onPress={() => setDemoOpen(true)} />}
        {hasPlates && <Button label="Plates" name={name} onPress={() => toggleHelper("plates")} />}
        {canWarmUp && <Button label="Warm-up" name={name} onPress={() => toggleHelper("warm-up")} />}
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
      {changes && (
        <View className="flex-row flex-wrap gap-2">
          <Button label="Swap" name={name} onPress={changes.onSwap} />
          <Button label="Skip" name={name} onPress={changes.onSkip} />
          <Button label="Move up" name={name} disabled={changes.moveTo(-1) === null} onPress={() => changes.onMove(changes.moveTo(-1)!)} />
          <Button label="Move down" name={name} disabled={changes.moveTo(1) === null} onPress={() => changes.onMove(changes.moveTo(1)!)} />
        </View>
      )}
    </Card>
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
    <Card>
      <Text className="font-body text-caption text-text-muted">
        {NOT_PERFORMED_LABEL[exercise.status as keyof typeof NOT_PERFORMED_LABEL]}
      </Text>
      <Text testID="not-performed-name" className="font-strong text-body text-text">
        {nameOf(exercise)}
      </Text>
      {exercise.setLogs.map((log, i) => (
        <View key={log.id} className="flex-row flex-wrap items-baseline gap-x-3">
          <Text testID="not-performed-set-log" className="font-body text-body text-text">
            {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
          </Text>
          <EffectiveLoad testID="effective-load" loadType={exercise.loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
        </View>
      ))}
    </Card>
  );
}

/**
 * The Rest Timer's large countdown. While `alertMayBeLate`, a running rest says so, above the countdown so that the
 * controls stay where they are, and offers the system setting that fixes it.
 */
function RestCountdown({ timer, now, alertMayBeLate }: { timer: RestTimer; now: number; alertMayBeLate: boolean }) {
  return (
    <View className="gap-2">
      {timer.status === "running" && alertMayBeLate && (
        <View className="gap-2">
          <Text className="font-body text-caption text-warning">The Rest Timer alert may be late: exact alarms are not allowed.</Text>
          <Button label="Allow exact alarms" onPress={() => void requestExactAlarmAccess()} />
        </View>
      )}
      <Text
        testID="rest-timer"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.2}
        style={{ fontVariant: ["tabular-nums"] }}
        className="text-center font-display text-display text-text"
      >
        {timer.status === "running" ? `Rest ${restText(restRemainingSeconds(timer, now))}` : "Rest over"}
      </Text>
    </View>
  );
}

/**
 * Add or subtract 15 seconds from a running rest, or skip it. Always one row of equal shares, never wrapping, so the
 * controls stay in thumb reach on a narrow screen and at a large text size.
 */
function RestControls({ running, onAdjust, onSkip }: { running: boolean; onAdjust: (seconds: number) => void; onSkip: () => void }) {
  return (
    <View testID="rest-timer-controls" className="flex-row gap-2">
      {running && (
        <>
          <View className="flex-1">
            <Button
              size="large"
              label="−15 s"
              accessibilityLabel="Subtract 15 seconds"
              onPress={() => onAdjust(-REST_ADJUSTMENT_SECONDS)}
            />
          </View>
          <View className="flex-1">
            <Button size="large" label="+15 s" accessibilityLabel="Add 15 seconds" onPress={() => onAdjust(REST_ADJUSTMENT_SECONDS)} />
          </View>
        </>
      )}
      <View className="flex-1">
        <Button size="large" label="Skip rest" onPress={onSkip} />
      </View>
    </View>
  );
}

/**
 * The live Session: its Exercises in order, Supersets grouped, each with its Set Logs and the entry for
 * the next set. The Rest Timer and the button that logs a set sit at the bottom. The button records on the Exercise
 * the next set is expected on, so each prescribed set is one tap; choosing another, or changing its entry, takes the
 * button there for one set. Every Set Log is saved the moment it is recorded; finishing stamps the end time.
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

  // The user's override of the expected sequence, until the next Set Log.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const expected = expectedExercise(active);
  const current = active.find((e) => e.id === chosenId) ?? expected;
  const draftOf = (id: string) => (changes: Partial<SetDraft>) =>
    setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? EMPTY_DRAFT), ...changes } }));
  const record = (exercise: SessionExercise) => (entry: SetLogEntry) => {
    setChosenId(null);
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
        choice={active.length > 1 || !expected ? { current: exercise.id === current?.id } : null}
        draft={drafts[exercise.id]}
        onDraft={draftOf(exercise.id)}
        onUse={() => setChosenId(exercise.id)}
        onRecord={record(exercise)}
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

  const resting = unfinished && timer.status !== "idle";
  const footer = (current || resting) && (
    <>
      {resting && <RestCountdown timer={timer} now={now} alertMayBeLate={alertMayBeLate} />}
      {/* Above the Rest Timer's controls: below them it would push them out of the bottom third of a short screen. */}
      {current && (
        <Text testID="log-set-target" numberOfLines={1} className="text-center font-body text-caption text-text-muted">
          {`${nameOf(current)} · set ${current.setLogs.length + 1}`}
        </Text>
      )}
      {resting && <RestControls running={timer.status === "running"} onAdjust={adjustTimer} onSkip={() => changeTimer(skipRest(timer))} />}
      {current && (
        <LogSet
          key={current.id}
          exercise={current}
          unit={unit}
          draft={drafts[current.id]}
          onDraft={draftOf(current.id)}
          onRecord={record(current)}
        />
      )}
    </>
  );

  return (
    // The footer's Rest Timer, set target and record button would leave no room above the keyboard for the set typed.
    <Screen footer={footer} keyboardCoversFooter>
      <SectionHeader variant="title" title={session.title} />
      {active.length === 0 && notPerformed.length === 0 && <EmptyState icon="dumbbell" title="No Exercises yet." />}
      {slotBlocks(active).map((block) =>
        block.kind === "slot" ? (
          card(block.slot)
        ) : (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${block.slots.map(nameOf).join(" + ")}`}
            className="gap-2 border-l-4 border-text-muted pl-3"
          >
            <SectionHeader title="Superset" />
            {block.slots.map(card)}
            {unfinished && (
              <View className="flex-row flex-wrap gap-2">
                <Button
                  label="Move Superset up"
                  name={block.slots.map(nameOf).join(" + ")}
                  disabled={moveBlock(active, block.slots[0].id, -1) === null}
                  onPress={() => moveSuperset(block.slots[0].id, -1)}
                />
                <Button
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
        <Card key={log.id}>
          <Text testID="cardio-log" className="font-body text-body text-text">
            {cardioLogText(log, unit)}
          </Text>
        </Card>
      ))}
      {unfinished && (
        <View className="gap-2">
          <Button
            label="Add Exercise"
            onPress={() => router.push({ pathname: "/sessions/[id]/add-exercise", params: { id: sessionId } })}
          />
          <Button label="Add cardio" onPress={() => router.push({ pathname: "/sessions/[id]/add-cardio", params: { id: sessionId } })} />
          <Button
            label="Finish Session"
            onPress={() => {
              api.finishSession(sessionId);
              void cancelRestEnd();
              router.replace({ pathname: "/sessions/[id]/report", params: { id: sessionId } });
            }}
          />
        </View>
      )}
    </Screen>
  );
}
