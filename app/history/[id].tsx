import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../src/components/AppDataProvider";
import { HistorySessionScreen } from "../../src/components/HistorySessionScreen";

/** @public Consumed by expo-router. */
export default function HistorySessionRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!useAppData().getSession(id)) return <Text className="p-6">Session not found.</Text>;
  return <HistorySessionScreen sessionId={id} />;
}
