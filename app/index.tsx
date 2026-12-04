import { Link } from "expo-router";
import { Text, View } from "react-native";

/** @public Consumed by expo-router. */
export default function HomeScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white p-6">
      <Text className="text-2xl font-bold">Next Up</Text>
      <Text className="mt-2 text-gray-600">No Next Up yet. Create a Program to get started.</Text>
      <Link href="/exercises" className="mt-6 text-lg text-blue-700">
        Exercises
      </Link>
      <Link href="/gym-profiles" className="mt-4 text-lg text-blue-700">
        Gym Profiles
      </Link>
    </View>
  );
}
