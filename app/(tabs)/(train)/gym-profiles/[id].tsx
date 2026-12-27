import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../src/components/AppDataProvider";
import { sessionStoreOf } from "../../../../src/components/session/sessionStore";
import { GymProfileEditor } from "../../../../src/components/GymProfileEditor";
import { EmptyState } from "../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../src/components/ui/Screen";
import { GYM_PROFILE_PRESETS } from "../../../../src/domain/gym-profile";

/** The Gym Profile `id`, or with `id` "new" one to make from the `preset`, which is there once it is saved. @public Consumed by expo-router. */
export default function EditGymProfileRoute() {
  const { id, preset } = useLocalSearchParams<{ id: string; preset?: string }>();
  const api = useAppData();
  const router = useRouter();
  const profile =
    id === "new" ? GYM_PROFILE_PRESETS.find((p) => p.id === preset)?.settings : api.listGymProfiles().find((p) => p.id === Number(id));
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
        if (id === "new") api.createGymProfile(settings);
        else api.updateGymProfile(Number(id), settings);
        sessionStoreOf(api).changedElsewhere();
        router.back();
      }}
    />
  );
}
