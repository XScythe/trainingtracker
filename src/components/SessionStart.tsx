import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/**
 * Starts a Session from a Workout Template, or freestyle without one, at the Gym Profile chosen here
 * (the active one unless switched). While another Session is unfinished, offers to continue it instead.
 */
export function SessionStart({ workoutTemplateId }: { workoutTemplateId: string | null }) {
  const api = useAppData();
  const router = useRouter();
  const template = workoutTemplateId === null ? null : api.getWorkoutTemplate(workoutTemplateId);
  const profiles = api.listGymProfiles();
  const [gymProfileId, setGymProfileId] = useState(() => api.getActiveGymProfile()?.id);
  const unfinished = api.getUnfinishedSession();
  const openSession = (id: string) => router.replace({ pathname: "/sessions/[id]", params: { id } });

  if (workoutTemplateId !== null && !template) {
    return (
      <Screen>
        <EmptyState title="Workout Template not found." />
      </Screen>
    );
  }
  const action = unfinished ? (
    <Button variant="primary" size="large" label="Continue" name={unfinished.title} onPress={() => openSession(unfinished.id)} />
  ) : (
    <Button
      variant="primary"
      size="large"
      label="Start Session"
      // The header's title is "Start Session" too.
      testID="start-session"
      onPress={() => openSession(api.startSession({ workoutTemplateId, gymProfileId }).id)}
    />
  );
  return (
    <Screen footer={action}>
      <SectionHeader variant="title" title={template?.name ?? "Freestyle"} />
      {unfinished ? (
        <Text className="font-body text-body text-warning">Finish or discard the unfinished Session first.</Text>
      ) : (
        <Card>
          <Text className="font-body text-caption text-text-muted">Gym Profile</Text>
          <View className="flex-row flex-wrap gap-2">
            {profiles.map((p) => (
              <Chip key={p.id} label={p.name} selected={p.id === gymProfileId} onPress={() => setGymProfileId(p.id)} />
            ))}
          </View>
        </Card>
      )}
    </Screen>
  );
}
