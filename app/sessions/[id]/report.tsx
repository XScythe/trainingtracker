import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../../src/components/AppDataProvider";
import { SessionReportScreen } from "../../../src/components/SessionReportScreen";

/** @public Consumed by expo-router. */
export default function SessionReportRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!useAppData().getSession(id)) return <Text className="p-6">Session not found.</Text>;
  return <SessionReportScreen sessionId={id} />;
}
