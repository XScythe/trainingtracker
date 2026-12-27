import { useLocalSearchParams } from "expo-router";
import { AddCardioLogScreen } from "../../../../../src/components/AddCardioLogScreen";

/** @public Consumed by expo-router. Changes a Cardio Log of a Session, finished or not. */
export default function EditCardioLogRoute() {
  const { id, cardioLogId } = useLocalSearchParams<{ id: string; cardioLogId: string }>();
  return <AddCardioLogScreen sessionId={id} cardioLogId={cardioLogId} />;
}
