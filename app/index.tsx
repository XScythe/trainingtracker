import { Link, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useAppData } from "../src/components/AppDataProvider";

/** @public Consumed by expo-router. */
export default function HomeScreen() {
  const api = useAppData();
  const [next, setNext] = useState(() => api.getNextUp());
  useFocusEffect(useCallback(() => setNext(api.getNextUp()), [api]));

  return (
    <View className="flex-1 items-center justify-center bg-white p-6">
      <Text className="text-2xl font-bold">Next Up</Text>
      {next === null && <Text className="mt-2 text-gray-600">No Next Up yet. Create a Program to get started.</Text>}
      {next && next.workoutTemplate === null && <Text className="mt-2 text-gray-600">Add a Workout Template to {next.program.name}.</Text>}
      {next?.workoutTemplate && (
        <>
          <Text testID="next-up" className="mt-2 text-xl">
            {next.workoutTemplate.name}
          </Text>
          <Text className="mt-1 text-gray-600">{`${next.program.name} · ${next.program.goalProfile}`}</Text>
        </>
      )}
      <Link href="/programs" className="mt-6 text-lg text-blue-700">
        Programs
      </Link>
      <Link href="/exercises" className="mt-4 text-lg text-blue-700">
        Exercises
      </Link>
      <Link href="/gym-profiles" className="mt-4 text-lg text-blue-700">
        Gym Profiles
      </Link>
    </View>
  );
}
