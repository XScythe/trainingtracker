import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { Choice } from "./Choice";

/**
 * Starts a Session from a Workout Template, or freestyle without one, at the Gym Profile chosen here
 * (the active one unless switched). While another Session is unfinished, offers to resume it instead.
 */
export function SessionStart({ workoutTemplateId }: { workoutTemplateId: string | null }) {
  const api = useAppData();
  const router = useRouter();
  const template = workoutTemplateId === null ? null : api.getWorkoutTemplate(workoutTemplateId);
  const profiles = api.listGymProfiles();
  const [gymProfileId, setGymProfileId] = useState(() => api.getActiveGymProfile()?.id);
  const unfinished = api.getUnfinishedSession();
  const openSession = (id: string) => router.replace({ pathname: "/sessions/[id]", params: { id } });

  if (workoutTemplateId !== null && !template) return <Text className="p-6">Workout Template not found.</Text>;
  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2">
      <Text className="text-lg font-bold">{template?.name ?? "Freestyle"}</Text>
      {unfinished ? (
        <View className="py-3">
          <Text className="text-gray-600">Finish or discard the unfinished Session first.</Text>
          <Action label="Resume" name={unfinished.title} onPress={() => openSession(unfinished.id)} />
        </View>
      ) : (
        <>
          <Text className="mt-4 text-base">Gym Profile</Text>
          <View className="mt-2 flex-row flex-wrap">
            {profiles.map((p) => (
              <Choice key={p.id} label={p.name} checked={p.id === gymProfileId} onPress={() => setGymProfileId(p.id)} />
            ))}
          </View>
          <View className="py-4">
            <Action label="Start Session" onPress={() => openSession(api.startSession({ workoutTemplateId, gymProfileId }).id)} />
          </View>
        </>
      )}
    </ScrollView>
  );
}
