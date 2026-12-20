import { Text, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { slotBlocks } from "../../domain/superset";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { ReorderList, type ReorderItem } from "../ui/ReorderList";
import { SectionHeader } from "../ui/SectionHeader";

const item = (key: string, label: string): ReorderItem => ({
  key,
  label,
  render: (handle) => (
    <View className="flex-row items-center">
      {handle}
      <Text numberOfLines={1} className="flex-1 font-strong text-body text-text">
        {label}
      </Text>
    </View>
  ),
});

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
  const blocks = slotBlocks(exercises).map((block) =>
    block.kind === "slot"
      ? { key: block.slot.id, slots: [block.slot], superset: false }
      : { key: block.supersetId, slots: block.slots, superset: true },
  );
  const idsOf = (key: string) => blocks.find((block) => block.key === key)!.slots.map((s) => s.id);
  return (
    <BottomSheet title="Reorder" onClose={onClose}>
      <ReorderList
        items={blocks.map((block) => item(block.key, block.slots.map(exerciseNameOf).join(" + ")))}
        onReorder={(keys) => onReorder(keys.flatMap(idsOf))}
      />
      {blocks.map(
        (block) =>
          block.superset && (
            <View key={block.key}>
              <SectionHeader title="Superset" />
              <ReorderList
                items={block.slots.map((slot) => item(slot.id, exerciseNameOf(slot)))}
                onReorder={(ids) => onReorder(blocks.flatMap((b) => (b.key === block.key ? ids : idsOf(b.key))))}
              />
            </View>
          ),
      )}
      <Button label="Done" name="reordering" onPress={onClose} />
    </BottomSheet>
  );
}
