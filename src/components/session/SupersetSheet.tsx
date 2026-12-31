import { View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { ExerciseThumb } from "../ExercisePhoto";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { ListRow } from "../ui/ListRow";
import { supersetOf } from "./liveSessionModule";

/**
 * Which Exercise is done back to back with `exercise`, a set of each in turn and one rest after both. One in a Superset says with what,
 * takes a further one, and can be done by itself again.
 */
export function SupersetSheet({
  exercise,
  active,
  onChange,
  onClose,
}: {
  exercise: SessionExercise;
  /** The Session's Exercises still to do, in order. */
  active: readonly SessionExercise[];
  /** With the Exercise to join it, or null to do those of its Superset one after the other again. */
  onChange: (other: SessionExercise | null) => void;
  onClose: () => void;
}) {
  const name = exerciseNameOf(exercise);
  const members = supersetOf(active, exercise);
  const choose = (other: SessionExercise | null) => {
    onClose();
    onChange(other);
  };
  const others = active.filter((e) => e.id !== exercise.id && !members.includes(e));
  return (
    <BottomSheet title={`Superset with ${name}`} onClose={onClose}>
      <View>
        {members
          .filter((e) => e.id !== exercise.id)
          .map((e) => (
            <ListRow
              key={e.id}
              leading={<ExerciseThumb exerciseId={e.exerciseId} size="small" />}
              title={exerciseNameOf(e)}
              subtitle="In this Superset"
            />
          ))}
        {others.map((e) => (
          <ListRow
            key={e.id}
            chevron={false}
            leading={<ExerciseThumb exerciseId={e.exerciseId} size="small" />}
            title={exerciseNameOf(e)}
            accessibilityLabel={`Superset ${name} with ${exerciseNameOf(e)}`}
            onPress={() => choose(e)}
          />
        ))}
      </View>
      {members.length > 0 && <Button icon="link-variant-off" label="Split Superset" onPress={() => choose(null)} />}
    </BottomSheet>
  );
}
