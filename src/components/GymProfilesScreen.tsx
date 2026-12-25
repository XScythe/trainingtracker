import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { presetSettings } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { sessionStoreOf } from "./session/sessionStore";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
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
          <SectionHeader title={profile.active ? `${profile.name} (active)` : profile.name} />
          <Text className="font-body text-caption text-text-muted">{profile.equipment.join(", ") || "No equipment"}</Text>
          <View className="flex-row flex-wrap gap-2">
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
            <Button
              label="Edit"
              name={profile.name}
              onPress={() => router.push({ pathname: "/gym-profiles/[id]", params: { id: String(profile.id) } })}
            />
            <Button
              label="Duplicate"
              name={profile.name}
              onPress={() => {
                api.duplicateGymProfile(profile.id);
                refresh();
              }}
            />
            {profiles.length > 1 && (
              <Button
                variant="danger"
                label="Delete"
                name={profile.name}
                onPress={() => {
                  api.deleteGymProfile(profile.id);
                  sessionStoreOf(api).changedElsewhere();
                  refresh();
                }}
              />
            )}
          </View>
        </Card>
      ))}
    </Screen>
  );
}
