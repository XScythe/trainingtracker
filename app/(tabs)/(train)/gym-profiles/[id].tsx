import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../src/components/AppDataProvider";
import { sessionStoreOf } from "../../../../src/components/session/sessionStore";
import { GymProfileEditor } from "../../../../src/components/GymProfileEditor";
import { EmptyState } from "../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function EditGymProfileRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  const profile = api.listGymProfiles().find((p) => p.id === Number(id));
  if (!profile)
    return (
      <Screen>
        <EmptyState title="Gym Profile not found." />
      </Screen>
    );
  return (
    <GymProfileEditor
      initial={profile}
      submitLabel="Save"
      onSubmit={(settings) => {
        api.updateGymProfile(profile.id, settings);
        sessionStoreOf(api).changedElsewhere();
        router.back();
      }}
    />
  );
}
