import { useState } from "react";
import { Text, View } from "react-native";
import type { Exercise } from "../../data/api";
import type { PreviousPerformance, SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import { helperTarget } from "../../domain/helper-target";
import { platesApply } from "../../domain/plates";
import { isHardSet, type ProgressionSuggestion } from "../../domain/progression";
import { SIDES } from "../../domain/set-log";
import { measured } from "../../domain/set-prescription";
import type { Kg, WeightUnit } from "../../domain/units";
import { warmUpSets } from "../../domain/warm-up";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { SetFields, loadAndAmountText, setLogText, type SetDraft } from "../SetLogForm";
import { prescriptionSummary } from "../SetPrescriptionForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Chip } from "../ui/Chip";
import { SectionHeader } from "../ui/SectionHeader";
import { EffectiveLoad, SetRow, PreviousAndSuggested, nextSet } from "./SetRow";

const NOT_PERFORMED_LABEL = { skipped: "Skipped", swapped: "Swapped out" } as const;

/**
 * One Exercise of the Session: its Set Prescription, the Set Logs recorded so far, and the entry for
 * the next set, which the footer's button logs while this is the current Exercise.
 * The entry is the Session's, kept by Session Exercise, so skipping or moving another Exercise, which
 * can take this one out of a Superset or into a different place in the screen, never clears it.
 * Its helpers open in place: the Exercise's demo sheet, the plate calculator for an Exercise loaded on a bar the
 * Gym Profile has, and suggested warm-ups for an external-weight Exercise before its first set; a unilateral
 * Exercise's are done on each side, so each step is inserted as a left and a right Set Log.
 */
export function ExerciseSets({
  exercise,
  details,
  previous,
  suggestion,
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
  previous: PreviousPerformance | null;
  suggestion: ProgressionSuggestion | null;
  /** The active Gym Profile; null when none is active. */
  profile: GymProfile | null;
  unit: WeightUnit;
  /** The body weight on the Session's day; null before the first Weigh-in. */
  bodyWeightKg: Kg | null;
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
  const name = exerciseNameOf(exercise);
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
  const suggested =
    suggestion &&
    `Suggested: ${loadAndAmountText({ loadKg: suggestion.loadKg, ...measured(exercise.measure, { amount: suggestion.amount }) }, exercise.loadType, unit)}`;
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
        <SetRow
          key={log.id}
          number={i + 1}
          log={log}
          loadType={exercise.loadType}
          bodyWeightKg={bodyWeightKg}
          previous={previousAt(hardIndex(i))}
          suggested={suggested}
          unit={unit}
        />
      ))}
      {(previous || suggested) && (
        <View className="flex-row flex-wrap items-baseline gap-x-3">
          <PreviousAndSuggested previous={previousAt(hardSetsDone)} suggested={suggested} unit={unit} />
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
                onRecord({ setType: "warm-up", measure: "reps", amount: reps, loadKg: warmUpKg, rir: null, side: warmUpSide });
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
export function NotPerformedExercise({
  exercise,
  unit,
  bodyWeightKg,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
}) {
  return (
    <Card>
      <Text className="font-body text-caption text-text-muted">
        {NOT_PERFORMED_LABEL[exercise.status as keyof typeof NOT_PERFORMED_LABEL]}
      </Text>
      <Text testID="not-performed-name" className="font-strong text-body text-text">
        {exerciseNameOf(exercise)}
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
