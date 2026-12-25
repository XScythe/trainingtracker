import { Link, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import type { Exercise } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { ExerciseImageLoop } from "./ExerciseImageLoop";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExerciseThumb } from "./ExercisePhoto";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

function AlternativeList({ title, items }: { title: string; items: Exercise[] }) {
  return (
    <Card>
      <SectionHeader title={title} />
      {items.length === 0 ? <EmptyState title="None for this Gym Profile." /> : null}
      {items.map((alt) => (
        <Link key={alt.id} href={{ pathname: "/exercises/[id]", params: { id: alt.id } }} asChild>
          <ListRow
            role="link"
            leading={<ExerciseThumb exerciseId={alt.id} />}
            accessibilityLabel={`Alternative ${alt.name}`}
            title={alt.name}
            subtitle={alt.equipment ?? "No equipment"}
          />
        </Link>
      ))}
    </Card>
  );
}

function Body({ children }: { children: string }) {
  return <Text className="font-body text-body text-text">{children}</Text>;
}

function origin(exercise: Exercise) {
  if (exercise.custom) return "Custom Exercise";
  return exercise.overridden ? "Bundled Exercise, edited by you" : "Bundled Exercise";
}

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
  return (
    <Screen>
      <View className="gap-1">
        <SectionHeader
          variant="title"
          title={exercise.name}
          action={
            <RoundButton
              look="plain"
              icon="pencil-outline"
              accessibilityLabel={`Edit ${exercise.name}`}
              onPress={() => router.push({ pathname: "/exercises/edit/[id]", params: { id: exercise.id } })}
            />
          }
        />
        <Text className="font-body text-body text-text-muted">{origin(exercise)}</Text>
        {exercise.excluded ? <Text className="font-body text-body text-warning">Excluded: never offered as an Alternative.</Text> : null}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {exercise.overridden ? (
          <Button
            variant="danger"
            label="Reset to original"
            onPress={() => {
              api.resetExercise(exercise.id);
              refresh();
            }}
          />
        ) : null}
        <Button
          label={exercise.excluded ? "Restore" : "Exclude"}
          onPress={() => {
            if (exercise.excluded) api.restoreExercise(exercise.id);
            else api.excludeExercise(exercise.id);
            refresh();
          }}
        />
      </View>
      <ExerciseImageLoop exerciseId={exercise.id} />
      <ExerciseProgress exerciseId={exercise.id} loadType={exercise.loadType} />
      <Card>
        <SectionHeader title="Movement pattern" />
        <Body>{exercise.movementPattern}</Body>
        <SectionHeader title="Primary muscles" />
        <Body>{exercise.primaryMuscles.join(", ") || "None listed"}</Body>
        <SectionHeader title="Secondary muscles" />
        <Body>{exercise.secondaryMuscles.join(", ") || "None listed"}</Body>
        <SectionHeader title="Equipment" />
        <Body>{exercise.equipment ?? "Not listed"}</Body>
      </Card>
      {exercise.notes ? (
        <Card>
          <SectionHeader title="Notes" />
          <Body>{exercise.notes}</Body>
        </Card>
      ) : null}
      <Card>
        <SectionHeader title="Cues" />
        {exercise.cues.map((cue, i) => (
          <Body key={i}>{`• ${cue}`}</Body>
        ))}
      </Card>
      <Card>
        <SectionHeader title="Instructions" />
        {exercise.instructions.map((step, i) => (
          <Body key={i}>{`${i + 1}. ${step}`}</Body>
        ))}
      </Card>
      <AlternativeList title="Same Pattern" items={samePattern} />
      <AlternativeList title="Same Muscles" items={sameMuscles} />
    </Screen>
  );
}
