import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { presetSettings, type GymProfile } from "../domain/gym-profile";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { sessionStoreOf } from "./session/sessionStore";
import { GymProfilePresetPicker } from "./GymProfilePresetPicker";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { ItemMenu } from "./ui/ItemMenu";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { useUndoableDelete } from "./useUndoableDelete";

/** Each Gym Profile on one row, the active one marked: a press edits it, and its ⋮ holds the rest. */
export function GymProfilesScreen() {
  const api = useAppData();
  const router = useRouter();
  const [profiles, setProfiles] = useState(() => api.listGymProfiles());
  const [adding, setAdding] = useState(false);
  const refresh = () => setProfiles(api.listGymProfiles());
  useFocusEffect(useCallback(() => setProfiles(api.listGymProfiles()), [api]));
  const deletion = useUndoableDelete();
  const shown = profiles.filter(({ id }) => String(id) !== deletion.hidden);
  const open = (id: number) => router.push({ pathname: "/gym-profiles/[id]", params: { id: String(id) } });

  const row = (profile: GymProfile) => {
    const kinds = profile.equipment.length;
    const equipment = kinds === 0 ? "No equipment" : `${kinds} ${kinds === 1 ? "kind" : "kinds"} of equipment`;
    return (
      <View key={profile.id} className="flex-row items-center">
        <View className="flex-1">
          <ListRow
            icon="map-marker-outline"
            title={profile.name}
            subtitle={profile.active ? `Active · ${equipment}` : equipment}
            accessibilityLabel={`Edit ${profile.name}`}
            trailing={profile.active ? <Icon name="check-circle" size={20} color={colors["on-tonal"]} /> : undefined}
            chevron={false}
            onPress={() => open(profile.id)}
          />
        </View>
        <ItemMenu
          name={profile.name}
          items={[
            ...(profile.active
              ? []
              : [
                  {
                    label: "Activate",
                    onPress: () => {
                      api.setActiveGymProfile(profile.id);
                      sessionStoreOf(api).changedElsewhere();
                      refresh();
                    },
                  },
                ]),
            {
              label: "Duplicate",
              onPress: () => {
                api.duplicateGymProfile(profile.id);
                refresh();
              },
            },
            // One always stays: loads are made from its plates.
            ...(shown.length > 1
              ? [
                  {
                    label: "Delete",
                    danger: true,
                    onPress: () =>
                      deletion.remove(String(profile.id), `Deleted ${profile.name}`, () => {
                        api.deleteGymProfile(profile.id);
                        sessionStoreOf(api).changedElsewhere();
                        refresh();
                      }),
                  },
                ]
              : []),
          ]}
        />
      </View>
    );
  };

  return (
    <Screen
      footer={
        <>
          {deletion.snackbar}
          <Button variant="primary" size="large" icon="plus" label="New Gym Profile" onPress={() => setAdding(true)} />
        </>
      }
    >
      <View>{shown.map(row)}</View>
      {adding && (
        <BottomSheet title="New Gym Profile" onClose={() => setAdding(false)}>
          <GymProfilePresetPicker
            onPick={(id) => {
              const created = api.createGymProfile(presetSettings(id));
              setAdding(false);
              refresh();
              open(created.id);
            }}
          />
        </BottomSheet>
      )}
    </Screen>
  );
}
