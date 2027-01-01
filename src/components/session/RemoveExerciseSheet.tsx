import type { SessionExercise } from "../../data/sessions";
import { exerciseNameOf } from "../sessionFormat";
import { ConfirmSheet } from "../ui/ConfirmSheet";

/** Asks before an Exercise with sets logged is removed from the Session, saying how many go with it. */
export function RemoveExerciseSheet({
  exercise,
  onConfirm,
  onClose,
}: {
  exercise: SessionExercise;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const name = exerciseNameOf(exercise);
  const { length } = exercise.setLogs;
  return (
    <ConfirmSheet
      title={`Remove ${name}?`}
      message={`${length} ${length === 1 ? "set is" : "sets are"} deleted with it.`}
      confirmLabel="Remove"
      name={name}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
