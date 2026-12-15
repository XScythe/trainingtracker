import { useLocalSearchParams } from "expo-router";
import { EditWeighInScreen } from "../../../../src/components/EditWeighInScreen";

/** @public Consumed by expo-router. */
export default function EditWeighInRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditWeighInScreen weighInId={id} />;
}
