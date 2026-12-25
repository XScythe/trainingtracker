import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { presetSettings } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { sessionStoreOf } from "./session/sessionStore";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

export function GymProfilesScreen() {
  const api = useAppData();
  const router = useRouter();
  const [profiles, setProfiles] = useState(() => api.listGymProfiles());
  const [adding, setAdding] = useState(false);
  const refresh = () => setProfiles(api.listGymProfiles());
  useFocusEffect(useCallback(() => setProfiles(api.listGymProfiles()), [api]));

  const footer = adding ? (
    <GymProfilePresetPicker
      onPick={(id) => {
        const created = api.createGymProfile(presetSettings(id));
        setAdding(false);
        refresh();
        router.push({ pathname: "/gym-profiles/[id]", params: { id: String(created.id) } });
      }}
    />
  ) : (
    <Button variant="primary" size="large" label="New Gym Profile" onPress={() => setAdding(true)} />
  );

  return (
    <Screen footer={footer}>
      {profiles.map((profile) => (
        <Card key={profile.id}>
          <View className="flex-row items-center gap-1">
            <View className="flex-1">
              <SectionHeader title={profile.active ? `${profile.name} (active)` : profile.name} />
            </View>
            <RoundButton
              look="plain"
              icon="pencil-outline"
              accessibilityLabel={`Edit ${profile.name}`}
              onPress={() => router.push({ pathname: "/gym-profiles/[id]", params: { id: String(profile.id) } })}
            />
            <RoundButton
              look="plain"
              icon="content-copy"
              accessibilityLabel={`Duplicate ${profile.name}`}
              onPress={() => {
                api.duplicateGymProfile(profile.id);
                refresh();
              }}
            />
            {profiles.length > 1 && (
              <RoundButton
                look="danger"
                icon="trash-can-outline"
                accessibilityLabel={`Delete ${profile.name}`}
                onPress={() => {
                  api.deleteGymProfile(profile.id);
                  sessionStoreOf(api).changedElsewhere();
                  refresh();
                }}
              />
            )}
          </View>
          <Text className="font-body text-caption text-text-muted">{profile.equipment.join(", ") || "No equipment"}</Text>
          {!profile.active && (
            <Button
              label="Activate"
              name={profile.name}
              onPress={() => {
                api.setActiveGymProfile(profile.id);
                sessionStoreOf(api).changedElsewhere();
                refresh();
              }}
            />
          )}
        </Card>
      ))}
    </Screen>
  );
}
