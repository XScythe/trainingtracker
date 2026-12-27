import { Text, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { bodyWeightLoadKg } from "../../domain/effective-load";
import type { Side, SetType } from "../../domain/set-log";
import { formatWeight, type Kg, type WeightUnit } from "../../domain/units";
import { SET_TYPE_LABEL, SetChoices } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";

/** What a set's set column opens: its Set Type, side, RIR and note, each applied as it is chosen. */
export function SetSheet({
  exercise,
  number,
  label,
  setType,
  side,
  rir,
  note,
  load,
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
  /** Why the choice made cannot be saved yet. */
  problems?: readonly string[] | undefined;
  onChange: (changes: { setType?: SetType; side?: Side | null; rir?: number | null; note?: string }) => void;
  /** Takes the set away, where that can be done. */
  remove: { label: "Delete set" | "Remove set"; onPress: () => void } | null;
  onClose: () => void;
}) {
  const exerciseName = exerciseNameOf(exercise);
  const name = `set ${number} ${exerciseName}`;
  const effectiveKg = bodyWeightLoadKg(exercise.loadType, load.kg, load.bodyWeightKg);
  const effectiveText = effectiveKg === null ? null : `${formatWeight(effectiveKg, load.unit)} ${load.unit}`;
  return (
    <BottomSheet
      title={`${exerciseName}, ${setType === "working" ? `set ${label}` : SET_TYPE_LABEL[setType].toLowerCase()}`}
      onClose={onClose}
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
      {remove && (
        <Button
          variant="danger"
          label={remove.label}
          name={`${number} ${exerciseName}`}
          onPress={() => {
            remove.onPress();
            onClose();
          }}
        />
      )}
      <Button label="Done" name={name} onPress={onClose} />
    </BottomSheet>
  );
}
