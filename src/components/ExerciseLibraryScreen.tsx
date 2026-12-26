import { Link } from "expo-router";
import { Keyboard, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { ExerciseFinder } from "./ExerciseFinder";
import { ExerciseThumb } from "./ExercisePhoto";
import { Button } from "./ui/Button";
import { ListRow } from "./ui/ListRow";

/** The whole library: a row opens its Exercise, and an Excluded one can be restored. */
export function ExerciseLibraryScreen() {
  const api = useAppData();
  return (
    <ExerciseFinder
      canShowExcluded
      renderRow={({ exercise: { id, name, excluded }, marked, subtitle }, refresh) => (
        <View className="flex-row items-center gap-2">
          <View className="flex-1">
            <Link href={{ pathname: "/exercises/[id]", params: { id } }} onPress={() => Keyboard.dismiss()} asChild>
              <ListRow
                role="link"
                testID="exercise-row"
                leading={<ExerciseThumb exerciseId={id} />}
                title={name}
                titleLines={2}
                marked={marked}
                subtitle={subtitle}
                oneLineSubtitle
              />
            </Link>
          </View>
          {excluded && (
            <Button
              label="Restore"
              name={name}
              onPress={() => {
                api.restoreExercise(id);
                refresh();
              }}
            />
          )}
        </View>
      )}
    />
  );
}
