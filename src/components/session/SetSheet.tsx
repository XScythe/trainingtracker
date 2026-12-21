import { Text } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import type { Side, SetType } from "../../domain/set-log";
import { SetChoices } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";

/** What a set's set column opens: its Set Type, side, RIR and note, each applied as it is chosen. */
export function SetSheet({
  exercise,
  number,
  setType,
  side,
  rir,
  note,
  problems = [],
  onChange,
  remove,
  onClose,
}: {
  exercise: SessionExercise;
  number: number;
  setType: SetType;
  side: Side | null;
  rir: number | null;
  note: string;
  /** Why the choice made cannot be saved yet. */
  problems?: readonly string[] | undefined;
  onChange: (changes: { setType?: SetType; side?: Side | null; rir?: number | null; note?: string }) => void;
  /** Takes the set away, where that can be done. */
  remove: { label: "Delete set" | "Remove set"; onPress: () => void } | null;
  onClose: () => void;
}) {
  const exerciseName = exerciseNameOf(exercise);
  const name = `set ${number} ${exerciseName}`;
  return (
    <BottomSheet title={`${exerciseName}, set ${number}`} onClose={onClose}>
      <SetChoices name={name} unilateral={exercise.unilateral} setType={setType} side={side} rir={rir} onChange={onChange} />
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
