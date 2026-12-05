import { Link } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { ExerciseImageLoop } from "./ExerciseImageLoop";

function AlternativeList({ title, items }: { title: string; items: Exercise[] }) {
  return (
    <>
      <Text className="mt-4 font-semibold">{title}</Text>
      {items.length === 0 ? <Text className="text-gray-600">None for this Gym Profile.</Text> : null}
      {items.map((alt) => (
        <Link key={alt.id} href={{ pathname: "/exercises/[id]", params: { id: alt.id } }} asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={`Alternative ${alt.name}`} className="py-2">
            <Text className="text-base">{alt.name}</Text>
            <Text className="text-sm text-gray-600">{alt.equipment ?? "No equipment"}</Text>
          </Pressable>
        </Link>
      ))}
    </>
  );
}

export function ExerciseDetailScreen({ exerciseId }: { exerciseId: string }) {
  const api = useAppData();
  const exercise = api.getExercise(exerciseId);
  if (!exercise) {
    return (
      <View className="flex-1 items-center justify-center bg-white p-6">
        <Text>Exercise not found.</Text>
      </View>
    );
  }
  const { samePattern, sameMuscles } = api.getAlternatives(exercise.id);
  return (
    <ScrollView className="flex-1 bg-white" contentContainerClassName="p-4">
      <Text className="text-2xl font-bold">{exercise.name}</Text>
      <ExerciseImageLoop exerciseId={exercise.id} />
      <Text className="mt-4 font-semibold">Movement pattern</Text>
      <Text>{exercise.movementPattern}</Text>
      <Text className="mt-4 font-semibold">Cues</Text>
      {exercise.cues.map((cue, i) => (
        <Text key={i} className="mt-1">
          • {cue}
        </Text>
      ))}
      <Text className="mt-4 font-semibold">Primary muscles</Text>
      <Text>{exercise.primaryMuscles.join(", ") || "None listed"}</Text>
      <Text className="mt-4 font-semibold">Secondary muscles</Text>
      <Text>{exercise.secondaryMuscles.join(", ") || "None listed"}</Text>
      <Text className="mt-4 font-semibold">Equipment</Text>
      <Text>{exercise.equipment ?? "Not listed"}</Text>
      <Text className="mt-4 font-semibold">Instructions</Text>
      {exercise.instructions.map((step, i) => (
        <Text key={i} className="mt-1">
          {i + 1}. {step}
        </Text>
      ))}
      <AlternativeList title="Same Pattern" items={samePattern} />
      <AlternativeList title="Same Muscles" items={sameMuscles} />
    </ScrollView>
  );
}
