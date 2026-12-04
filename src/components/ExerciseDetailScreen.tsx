import { ScrollView, Text, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { ExerciseImageLoop } from "./ExerciseImageLoop";

export function ExerciseDetailScreen({ exerciseId }: { exerciseId: string }) {
  const exercise = useAppData().getExercise(exerciseId);
  if (!exercise) {
    return (
      <View className="flex-1 items-center justify-center bg-white p-6">
        <Text>Exercise not found.</Text>
      </View>
    );
  }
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
    </ScrollView>
  );
}
