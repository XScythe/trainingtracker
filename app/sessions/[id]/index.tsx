import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../../src/components/AppDataProvider";
import { SessionScreen } from "../../../src/components/SessionScreen";

/** @public Consumed by expo-router. */
export default function SessionRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!useAppData().getSession(id)) return <Text className="p-6">Session not found.</Text>;
  return <SessionScreen sessionId={id} />;
}
