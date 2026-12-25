import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { restAppliesAfter } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { slotSummary } from "./SetPrescriptionForm";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { ChipRow } from "./ui/ChipRow";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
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
  const unit = api.getWeightUnit() ?? "kg";
  const slots = template ? api.listExerciseSlots(template.id) : [];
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
    <Button
      variant="primary"
      size="large"
      icon="play"
      label="Continue"
      name={unfinished.title}
      onPress={() => openSession(unfinished.id)}
    />
  ) : (
    <Button
      variant="primary"
      size="large"
      icon="play"
      label="Start Session"
      // The header's title is "Start Session" too.
      testID="start-session"
      onPress={() => openSession(api.startSession({ workoutTemplateId, gymProfileId }).id)}
    />
  );
  return (
    <Screen footer={action}>
      <SectionHeader variant="title" title={template?.name ?? "Freestyle"} />
      {!template && !unfinished && <Text className="font-body text-body text-text-muted">Exercises are added as you go.</Text>}
      {unfinished ? (
        <Text className="font-body text-body text-warning">Finish or discard the unfinished Session first.</Text>
      ) : (
        // One Gym Profile leaves nothing to choose.
        profiles.length > 1 && (
          <View className="gap-2">
            <Text className="font-body text-caption text-text-muted">Gym Profile</Text>
            <ChipRow label="Gym Profile">
              {profiles.map((p) => (
                <Chip key={p.id} label={p.name} selected={p.id === gymProfileId} onPress={() => setGymProfileId(p.id)} />
              ))}
            </ChipRow>
          </View>
        )
      )}
      {template && !unfinished && (
        <View>
          {slots.map((slot) => (
            <ListRow
              key={slot.id}
              leading={<ExerciseThumb exerciseId={slot.exerciseId} />}
              title={slot.exerciseName ?? slot.exerciseId}
              subtitle={slotSummary(slot, unit, restAppliesAfter(slots, slot.id))}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}
