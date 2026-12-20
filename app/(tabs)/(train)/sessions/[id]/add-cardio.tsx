import { useLocalSearchParams } from "expo-router";
import { AddCardioLogScreen } from "../../../../../src/components/AddCardioLogScreen";

/** @public Consumed by expo-router. Adds a Cardio Log to a Session. */
export default function AddCardioLogRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AddCardioLogScreen sessionId={id} />;
}
