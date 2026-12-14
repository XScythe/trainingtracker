import { View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { moveBlockTo, moveWithinSupersetTo, slotBlocks } from "../../domain/superset";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { ReorderList } from "../ui/ReorderList";
import { SectionHeader } from "../ui/SectionHeader";

const item = (exercise: SessionExercise) => ({ key: exercise.id, label: exerciseNameOf(exercise) });

/**
 * The order of the Exercises still to do, dragged by their handles: a Superset moves as one, and its own Exercises are put
 * in order in a list of their own below. Each move is saved at once.
 */
export function ReorderSheet({
  exercises,
  onReorder,
  onClose,
}: {
  /** The active ones, in order. */
  exercises: readonly SessionExercise[];
  onReorder: (orderedIds: string[]) => void;
  onClose: () => void;
}) {
  const blocks = slotBlocks(exercises);
  return (
    <BottomSheet title="Reorder" onClose={onClose}>
      <ReorderList
        items={blocks.map((block) =>
          block.kind === "slot" ? item(block.slot) : { key: block.slots[0].id, label: block.slots.map(exerciseNameOf).join(" + ") },
        )}
        onMove={(id, to) => onReorder(moveBlockTo(exercises, id, to))}
      />
      {blocks.map(
        (block) =>
          block.kind === "superset" && (
            <View key={block.supersetId}>
              <SectionHeader title="Superset" />
              <ReorderList items={block.slots.map(item)} onMove={(id, to) => onReorder(moveWithinSupersetTo(exercises, id, to))} />
            </View>
          ),
      )}
      <Button label="Done" name="reordering" onPress={onClose} />
    </BottomSheet>
  );
}
