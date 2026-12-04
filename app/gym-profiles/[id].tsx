import { useLocalSearchParams, useRouter } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../src/components/AppDataProvider";
import { GymProfileEditor } from "../../src/components/GymProfileEditor";

/** @public Consumed by expo-router. */
export default function EditGymProfileRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  const profile = api.listGymProfiles().find((p) => p.id === Number(id));
  if (!profile) return <Text className="p-6">Gym Profile not found.</Text>;
  return (
    <GymProfileEditor
      initial={profile}
      submitLabel="Save"
      onSubmit={(settings) => {
        api.updateGymProfile(profile.id, settings);
        router.back();
      }}
    />
  );
}
