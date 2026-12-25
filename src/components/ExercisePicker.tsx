import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { ExerciseFinder, ExercisePreview } from "./ExerciseFinder";
import { Button } from "./ui/Button";
import { ListRow } from "./ui/ListRow";
import { RoundButton } from "./ui/RoundButton";

/**
 * Picks Exercises for a Workout Template or a Session. A press on a row adds that one at once; its ＋ gathers several, which the
 * footer then adds together, in the order they were gathered. A photo shows the Exercise and adds nothing.
 */
export function ExercisePicker({ here, onPick }: { here: readonly string[]; onPick: (exerciseIds: string[]) => void }) {
  const api = useAppData();
  const router = useRouter();
  const [gathered, setGathered] = useState<readonly string[]>([]);
  const gathering = gathered.length > 0;
  // The page a photo opens can exclude or delete one of them.
  useFocusEffect(
    useCallback(() => {
      const isThere = (id: string) => api.getExercise(id)?.excluded === false;
      setGathered((ids) => (ids.every(isThere) ? ids : ids.filter(isThere)));
    }, [api]),
  );
  // The screen is left by the first press: a double tap adds nothing twice.
  const left = useRef(false);
  const pick = (ids: string[]) => {
    if (left.current) return;
    left.current = true;
    onPick(ids);
  };

  return (
    <ExerciseFinder
      here={here}
      footer={
        gathering && (
          <>
            {/* A search hides the rows they were gathered from. */}
            <Text testID="gathered" numberOfLines={2} className="text-center font-body text-caption text-text-muted">
              {gathered.map((id) => api.getExercise(id)?.name).join(", ")}
            </Text>
            <Button
              variant="primary"
              size="large"
              label={`Add ${gathered.length} ${gathered.length === 1 ? "Exercise" : "Exercises"}`}
              onPress={() => pick([...gathered])}
            />
          </>
        )
      }
      renderRow={({ exercise, marked, subtitle }) => {
        const { id, name } = exercise;
        const has = gathered.includes(id);
        const toggle = () => setGathered((ids) => (has ? ids.filter((other) => other !== id) : [...ids, id]));
        return (
          <View className="flex-row items-center gap-3">
            <ExercisePreview exercise={exercise} onOpen={() => router.push({ pathname: "/exercises/[id]", params: { id } })} />
            <View className="flex-1">
              <ListRow
                testID="picker-exercise"
                accessibilityLabel={has ? `Take back ${name}` : `Add ${name}`}
                title={name}
                titleLines={2}
                marked={marked}
                subtitle={subtitle}
                oneLineSubtitle
                chevron={false}
                // Once some are gathered, a slip on a row must not leave them behind.
                onPress={gathering ? toggle : () => pick([id])}
              />
            </View>
            <RoundButton
              look={has ? "chosen" : "plain"}
              icon={has ? "check" : "plus"}
              accessibilityLabel={has ? `Deselect ${name}` : `Select ${name}`}
              onPress={toggle}
            />
          </View>
        );
      }}
    />
  );
}
