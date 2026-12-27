import type { Exercise } from "../data/api";
import { ExerciseFinder } from "./ExerciseFinder";
import { ExerciseThumb } from "./ExercisePhoto";
import { ListRow } from "./ui/ListRow";
import { RoundButton } from "./ui/RoundButton";
import { SectionHeader } from "./ui/SectionHeader";

/** Searches the whole library for what a name of an Import Source means. */
export function ExerciseSearch({ title, onPick, onCancel }: { title: string; onPick: (exercise: Exercise) => void; onCancel: () => void }) {
  return (
    <ExerciseFinder
      everything
      autoFocus
      searchTestID="exercise-search"
      top={
        <SectionHeader
          variant="title"
          title={title}
          action={<RoundButton look="plain" icon="close" accessibilityLabel="Cancel" onPress={onCancel} />}
        />
      }
      renderRow={({ exercise, marked, subtitle }) => (
        <ListRow
          testID="search-result"
          leading={<ExerciseThumb exerciseId={exercise.id} />}
          title={exercise.name}
          titleLines={2}
          marked={marked}
          subtitle={subtitle}
          oneLineSubtitle
          chevron={false}
          onPress={() => onPick(exercise)}
        />
      )}
    />
  );
}
