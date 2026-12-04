import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { presetSettings } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";

function Action({ label, name, onPress }: { label: string; name?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name ? `${label} ${name}` : label} onPress={onPress} className="mr-4 py-1">
      <Text className="text-blue-700">{label}</Text>
    </Pressable>
  );
}

export function GymProfilesScreen() {
  const api = useAppData();
  const router = useRouter();
  const [profiles, setProfiles] = useState(() => api.listGymProfiles());
  const [adding, setAdding] = useState(false);
  const refresh = () => setProfiles(api.listGymProfiles());
  useFocusEffect(useCallback(() => setProfiles(api.listGymProfiles()), [api]));

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2">
      {profiles.map((profile) => (
        <View key={profile.id} className="border-b border-gray-200 py-3">
          <Text className="text-base">
            {profile.name}
            {profile.active ? " (active)" : ""}
          </Text>
          <Text className="text-sm text-gray-600">{profile.equipment.join(", ") || "No equipment"}</Text>
          <View className="flex-row flex-wrap">
            {!profile.active && (
              <Action
                label="Activate"
                name={profile.name}
                onPress={() => {
                  api.setActiveGymProfile(profile.id);
                  refresh();
                }}
              />
            )}
            <Action
              label="Edit"
              name={profile.name}
              onPress={() => router.push({ pathname: "/gym-profiles/[id]", params: { id: String(profile.id) } })}
            />
            <Action
              label="Duplicate"
              name={profile.name}
              onPress={() => {
                api.duplicateGymProfile(profile.id);
                refresh();
              }}
            />
            {profiles.length > 1 && (
              <Action
                label="Delete"
                name={profile.name}
                onPress={() => {
                  api.deleteGymProfile(profile.id);
                  refresh();
                }}
              />
            )}
          </View>
        </View>
      ))}
      <View className="py-4">
        {adding ? (
          <GymProfilePresetPicker
            onPick={(id) => {
              const created = api.createGymProfile(presetSettings(id));
              setAdding(false);
              refresh();
              router.push({ pathname: "/gym-profiles/[id]", params: { id: String(created.id) } });
            }}
          />
        ) : (
          <Action label="New Gym Profile" onPress={() => setAdding(true)} />
        )}
      </View>
    </ScrollView>
  );
}
