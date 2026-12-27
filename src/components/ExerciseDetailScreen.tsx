import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { ExerciseMetadata } from "../domain/exercise-metadata";
import { useAppData } from "./AppDataProvider";
import { ExerciseDemo } from "./ExerciseDemo";
import { Cues, ExerciseNotes, ExerciseTags, HowTo } from "./ExerciseGuide";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExercisePhoto } from "./ExercisePhoto";
import { headerActions } from "./navigation";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { HeaderButton } from "./ui/HeaderButton";
import { ItemMenu } from "./ui/ItemMenu";
import { PressArea } from "./ui/PressArea";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";
import { UNDO_MS } from "./useUndoableDelete";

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
              <Text numberOfLines={2} className="font-strong text-body text-text">
                {item.name}
              </Text>
            </PressArea>
          )}
        />
      )}
    </View>
  );
}

/** What goes with a Custom Exercise and what stays, before it is deleted. */
const deletionText = (templates: readonly string[]) =>
  `${templates.length > 0 ? `It also leaves ${templates.join(", ")}. ` : ""}Past Sessions keep it. This cannot be undone.`;

/** How an Exercise is done, how it goes, and what could take its place; what changes it is in the header. */
export function ExerciseDetailScreen({ exerciseId }: { exerciseId: string }) {
  const api = useAppData();
  const router = useRouter();
  const [, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useFocusEffect(refresh);
  // What a reset took away, while that can be taken back.
  const [beforeReset, setBeforeReset] = useState<ExerciseMetadata | null>(null);
  useEffect(() => {
    if (!beforeReset) return undefined;
    const id = setTimeout(() => setBeforeReset(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [beforeReset]);
  const [deleting, setDeleting] = useState(false);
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
  // A deleted one is only read, from a Session it was done in.
  const actions = headerActions(() =>
    exercise.deleted ? null : (
      <>
        {!exercise.excluded && (
          <HeaderButton
            icon={exercise.favorite ? "star" : "star-outline"}
            label={exercise.favorite ? `Remove ${exercise.name} from Favorites` : `Add ${exercise.name} to Favorites`}
            onPress={change((id) => api.setFavorite(id, !exercise.favorite))}
          />
        )}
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
            ...(exercise.custom ? [{ label: "Delete", danger: true, onPress: () => setDeleting(true) }] : []),
            ...(exercise.overridden
              ? [{ label: "Reset to original", danger: true, onPress: change((id) => setBeforeReset(api.resetExercise(id))) }]
              : []),
          ]}
        />
      </>
    ),
  );
  return (
    <>
      <Stack.Screen options={{ headerRight: actions }} />
      <Screen
        footer={
          beforeReset && (
            <Snackbar
              message="Reset to original"
              actionLabel="Undo"
              onAction={() => {
                api.updateExercise(exercise.id, beforeReset);
                setBeforeReset(null);
              }}
            />
          )
        }
      >
        <ExerciseDemo exerciseId={exercise.id} />
        <SectionHeader variant="title" title={exercise.name} />
        <ExerciseTags exercise={exercise} />
        <Cues cues={exercise.cues} />
        <ExerciseNotes notes={exercise.notes} />
        <HowTo instructions={exercise.instructions} />
        <ExerciseProgress exerciseId={exercise.id} loadType={exercise.loadType} />
        <AlternativeRow title="Same Pattern" items={samePattern} />
        <AlternativeRow title="Same Muscles" items={sameMuscles} />
        {deleting && (
          <BottomSheet title={`Delete ${exercise.name}?`} onClose={() => setDeleting(false)}>
            <Text className="font-body text-body text-text">{deletionText(api.listTemplatesWith(exercise.id))}</Text>
            <Button
              variant="danger"
              label="Delete"
              name={exercise.name}
              onPress={() => {
                setDeleting(false);
                api.deleteCustomExercise(exercise.id);
                router.back();
              }}
            />
            <Button label="Keep" name={exercise.name} onPress={() => setDeleting(false)} />
          </BottomSheet>
        )}
      </Screen>
    </>
  );
}
