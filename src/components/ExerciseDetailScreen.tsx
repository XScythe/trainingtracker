import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { ExerciseDemo } from "./ExerciseDemo";
import { Cues, ExerciseNotes, ExerciseTags, HowTo } from "./ExerciseGuide";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExercisePhoto } from "./ExercisePhoto";
import { headerActions } from "./navigation";
import { EmptyState } from "./ui/EmptyState";
import { HeaderButton } from "./ui/HeaderButton";
import { ItemMenu } from "./ui/ItemMenu";
import { PressArea } from "./ui/PressArea";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** Alternatives as cards of their photos, one row that scrolls sideways. */
function AlternativeRow({ title, items }: { title: string; items: Exercise[] }) {
  const router = useRouter();
  return (
    <View className="gap-3">
      <SectionHeader title={title} />
      {items.length === 0 ? (
        <Text className="font-body text-body text-text-muted">None for this Gym Profile.</Text>
      ) : (
        <FlatList
          horizontal
          data={items}
          keyExtractor={({ id }) => id}
          showsHorizontalScrollIndicator={false}
          className="-mx-4"
          contentContainerClassName="gap-3 px-4"
          renderItem={({ item }) => (
            <PressArea
              accessibilityLabel={`Alternative ${item.name}`}
              accessibilityHint={item.equipment ?? "No equipment"}
              className="w-36 gap-2"
              onPress={() => router.push({ pathname: "/exercises/[id]", params: { id: item.id } })}
            >
              <View className="h-24 overflow-hidden rounded-control">
                <ExercisePhoto exerciseId={item.id} />
              </View>
              <View>
                <Text numberOfLines={2} className="font-strong text-body text-text">
                  {item.name}
                </Text>
                <Text numberOfLines={1} className="font-body text-caption text-text-muted">
                  {item.equipment ?? "No equipment"}
                </Text>
              </View>
            </PressArea>
          )}
        />
      )}
    </View>
  );
}

/** How an Exercise is done, how it goes, and what could take its place; what changes it is in the header. */
export function ExerciseDetailScreen({ exerciseId }: { exerciseId: string }) {
  const api = useAppData();
  const router = useRouter();
  const [, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useFocusEffect(refresh);
  const exercise = api.getExercise(exerciseId);
  if (!exercise) {
    return (
      <Screen>
        <EmptyState title="Exercise not found." />
      </Screen>
    );
  }
  const { samePattern, sameMuscles } = api.getAlternatives(exercise.id);
  const change = (act: (id: string) => void) => () => {
    act(exercise.id);
    refresh();
  };
  const actions = headerActions(() => (
    <>
      <HeaderButton
        icon="pencil-outline"
        label={`Edit ${exercise.name}`}
        onPress={() => router.push({ pathname: "/exercises/edit/[id]", params: { id: exercise.id } })}
      />
      <ItemMenu
        name={exercise.name}
        items={[
          exercise.excluded
            ? { label: "Restore", onPress: change((id) => api.restoreExercise(id)) }
            : { label: "Exclude", onPress: change((id) => api.excludeExercise(id)) },
          ...(exercise.overridden ? [{ label: "Reset to original", danger: true, onPress: change((id) => api.resetExercise(id)) }] : []),
        ]}
      />
    </>
  ));
  return (
    <>
      <Stack.Screen options={{ headerRight: actions }} />
      <Screen>
        <ExerciseDemo exerciseId={exercise.id} />
        <SectionHeader variant="title" title={exercise.name} />
        <ExerciseTags exercise={exercise} />
        <Cues cues={exercise.cues} />
        <ExerciseNotes notes={exercise.notes} />
        <HowTo instructions={exercise.instructions} />
        <ExerciseProgress exerciseId={exercise.id} loadType={exercise.loadType} />
        <AlternativeRow title="Same Pattern" items={samePattern} />
        <AlternativeRow title="Same Muscles" items={sameMuscles} />
      </Screen>
    </>
  );
}
