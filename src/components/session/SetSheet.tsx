import { useState } from "react";
import { Text, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { movedBodyWeightKg } from "../../domain/body-weight-share";
import { bodyWeightLoadKg } from "../../domain/effective-load";
import type { ExercisePerformance } from "../../domain/personal-records";
import { isHardSet } from "../../domain/progression";
import type { Side, SetType } from "../../domain/set-log";
import { formatWeight, type Kg, type WeightUnit } from "../../domain/units";
import { hardSetsText } from "../recordFormat";
import { SET_TYPE_LABEL, SetChoices } from "../SetLogForm";
import { exerciseNameOf, formatShortDate } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { TextField } from "../ui/TextField";
import { colors } from "../../theme";

/** How many Sessions back the sheet looks. */
const LAST_TIMES = 3;

/** What the Exercise's Hard Sets were in its last Sessions, the latest first, behind a press: the row already says what the last one was. */
function LastTimes({ performances, unit }: { performances: readonly ExercisePerformance[]; unit: WeightUnit }) {
  const [open, setOpen] = useState(false);
  const last = performances
    .filter(({ setLogs }) => setLogs.some(isHardSet))
    .slice(-LAST_TIMES)
    // `toReversed` is missing on the phone's runtime.
    .map((_, i, latest) => latest[latest.length - 1 - i]!);
  if (last.length === 0) return null;
  return (
    <View className="gap-1">
      <PressArea
        accessibilityLabel="Last times"
        expanded={open}
        className="flex-row items-center justify-between"
        onPress={() => setOpen(!open)}
      >
        <Text className="font-display text-heading text-text">Last times</Text>
        <Icon name={open ? "chevron-up" : "chevron-down"} color={colors["text-muted"]} />
      </PressArea>
      {open &&
        last.map(({ sessionId, startedAt, loadType, setLogs }) => (
          <View key={`${sessionId}-${loadType}`} testID="last-time" accessible className="flex-row items-baseline gap-3">
            <Text style={{ fontVariant: ["tabular-nums"] }} className="min-w-14 font-body text-body text-text-muted">
              {formatShortDate(startedAt)}
            </Text>
            <Text style={{ fontVariant: ["tabular-nums"] }} className="flex-1 font-strong text-body text-text">
              {hardSetsText(setLogs, loadType, unit)}
            </Text>
          </View>
        ))}
    </View>
  );
}

/**
 * What a set's set column opens: its Set Type, side, RIR and note, each applied as it is chosen, and the last times. What is done to
 * the whole set, taking it away and being done with it, stands beside its name, so that the choices fit a small screen.
 */
export function SetSheet({
  exercise,
  number,
  label,
  setType,
  side,
  rir,
  note,
  load,
  performances,
  problems = [],
  onChange,
  remove,
  onClose,
}: {
  exercise: SessionExercise;
  /** Its place in the table, for the names of what is in the sheet. */
  number: number;
  /** What its row and the player call it, e.g. "2" where a warm-up stands before it. */
  label: string;
  setType: SetType;
  side: Side | null;
  rir: number | null;
  note: string;
  /** The load as entered, and the body weight on the Session's day, which says what a bodyweight or assisted set effectively moves. */
  load: { kg: Kg | null; bodyWeightKg: Kg | null; unit: WeightUnit };
  /** The Exercise's finished Sessions, oldest first. */
  performances: readonly ExercisePerformance[];
  /** Why the choice made cannot be saved yet. */
  problems?: readonly string[] | undefined;
  onChange: (changes: { setType?: SetType; side?: Side | null; rir?: number | null; note?: string }) => void;
  /** Takes the set away, where that can be done. */
  remove: { label: "Delete set" | "Remove set"; onPress: () => void } | null;
  onClose: () => void;
}) {
  const exerciseName = exerciseNameOf(exercise);
  const name = `set ${number} ${exerciseName}`;
  // Nothing of the body weight is in it for an Exercise that moves none.
  const effectiveKg =
    exercise.bodyWeightShare === 0 ? null : bodyWeightLoadKg(exercise.loadType, load.kg, movedBodyWeightKg(load.bodyWeightKg, exercise));
  const effectiveText = effectiveKg === null ? null : `${formatWeight(effectiveKg, load.unit)} ${load.unit}`;
  return (
    <BottomSheet
      title={setType === "working" ? `Set ${label}` : `${SET_TYPE_LABEL[setType]} set`}
      onClose={onClose}
      action={
        <View className="flex-row gap-2">
          {remove && (
            <RoundButton
              look="danger"
              icon="trash-can-outline"
              accessibilityLabel={`${remove.label} ${number} ${exerciseName}`}
              onPress={() => {
                remove.onPress();
                onClose();
              }}
            />
          )}
          <RoundButton look="chosen" icon="check" accessibilityLabel={`Done ${name}`} onPress={onClose} />
        </View>
      }
    >
      <SetChoices name={name} unilateral={exercise.unilateral} setType={setType} side={side} rir={rir} onChange={onChange} />
      {effectiveText !== null && (
        <View
          testID="effective-load"
          accessible
          accessibilityLabel={`Effective load ${effectiveText}`}
          className="flex-row items-center justify-between"
        >
          <Text className="font-strong text-body text-text">Effective load</Text>
          <Text style={{ fontVariant: ["tabular-nums"] }} className="font-display text-row text-text">
            {effectiveText}
          </Text>
        </View>
      )}
      <TextField label="Note" value={note} onChangeText={(text) => onChange({ note: text })} />
      {problems.map((problem) => (
        <Text key={problem} className="font-body text-caption text-danger">
          {problem}
        </Text>
      ))}
      <LastTimes performances={performances} unit={load.unit} />
    </BottomSheet>
  );
}
