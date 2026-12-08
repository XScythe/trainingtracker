import { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import type { CustomExerciseInput } from "../data/api";
import { LOAD_TYPES, MOVEMENT_PATTERNS, type LoadType } from "../domain/exercise-enrichment";
import { metadataProblems, withListedEquipment } from "../domain/exercise-metadata";
import { gymProfileEquipmentOptions } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { pickExercisePhoto } from "./exercisePhoto";

export const LOAD_TYPE_LABELS: Record<LoadType, string> = {
  external: "External weight",
  bodyweight: "Bodyweight with added load",
  assisted: "Assisted bodyweight",
  time: "Time held",
  distance: "Distance",
};

const NO_EQUIPMENT = "none";

export const blankExercise: CustomExerciseInput = {
  name: "",
  movementPattern: "isolation",
  primaryMuscles: [],
  secondaryMuscles: [],
  equipment: null,
  requiredEquipment: [],
  loadType: "external",
  unilateral: false,
  notes: "",
  photoUri: null,
};

function Chips({
  label,
  options,
  selected,
  onToggle,
  render = (o) => o,
}: {
  label: string;
  options: readonly string[];
  selected: readonly string[];
  onToggle: (option: string) => void;
  render?: (option: string) => string;
}) {
  return (
    <>
      <Text className="mt-4 text-gray-700">{label}</Text>
      <View className="flex-row flex-wrap">
        {options.map((option) => {
          const on = selected.includes(option);
          return (
            <Pressable
              key={option}
              accessibilityRole="checkbox"
              accessibilityLabel={`${label} ${render(option)}`}
              accessibilityState={{ checked: on }}
              onPress={() => onToggle(option)}
              className={`mb-2 mr-2 rounded-full border px-3 py-1 ${on ? "border-black bg-black" : "border-gray-400"}`}
            >
              <Text className={on ? "text-white" : "text-black"}>{render(option)}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

const toggled = (list: string[], option: string) => (list.includes(option) ? list.filter((m) => m !== option) : [...list, option]);

/** Edits an Exercise's metadata; `withPhoto` adds the optional photo of a Custom Exercise. */
export function ExerciseEditor({
  initial,
  withPhoto,
  submitLabel,
  onSubmit,
}: {
  initial: CustomExerciseInput;
  withPhoto: boolean;
  submitLabel: string;
  onSubmit: (input: CustomExerciseInput) => void;
}) {
  const api = useAppData();
  const options = useMemo(() => api.getExerciseFilterOptions(), [api]);
  const equipmentOptions = useMemo(() => [NO_EQUIPMENT, ...gymProfileEquipmentOptions(options.equipment)], [options]);
  const [input, setInput] = useState(initial);
  // What it needs may name Equipment the library no longer lists; those stay visible so they can be removed.
  const requirementOptions = [
    ...new Set([...gymProfileEquipmentOptions(options.equipment).filter((o) => o !== "body only"), ...initial.requiredEquipment]),
  ];
  const [problem, setProblem] = useState<string | null>(null);
  const set = (changes: Partial<CustomExerciseInput>) => setInput((current) => ({ ...current, ...changes }));

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <Text className="text-gray-700">Name</Text>
      <TextInput
        accessibilityLabel="Name"
        value={input.name}
        onChangeText={(name) => set({ name })}
        className="rounded-lg border border-gray-400 px-3 py-2"
      />
      <Chips
        label="Movement pattern"
        options={MOVEMENT_PATTERNS}
        selected={[input.movementPattern]}
        onToggle={(p) => set({ movementPattern: p as CustomExerciseInput["movementPattern"] })}
      />
      <Chips
        label="Primary muscles"
        options={options.muscles}
        selected={input.primaryMuscles}
        onToggle={(m) => set({ primaryMuscles: toggled(input.primaryMuscles, m) })}
      />
      <Chips
        label="Secondary muscles"
        options={options.muscles}
        selected={input.secondaryMuscles}
        onToggle={(m) => set({ secondaryMuscles: toggled(input.secondaryMuscles, m) })}
      />
      <Chips
        label="Equipment"
        options={equipmentOptions}
        selected={[input.equipment ?? NO_EQUIPMENT]}
        onToggle={(e) => setInput((current) => withListedEquipment(current, e === NO_EQUIPMENT ? null : e))}
      />
      <Chips
        label="Equipment needed"
        options={requirementOptions}
        selected={input.requiredEquipment}
        onToggle={(e) => set({ requiredEquipment: toggled(input.requiredEquipment, e) })}
      />
      <Text className="text-sm text-gray-600">A Gym Profile needs every selected item, but any one selected bar will do.</Text>
      <Chips
        label="Load type"
        options={LOAD_TYPES}
        selected={[input.loadType]}
        onToggle={(t) => set({ loadType: t as LoadType })}
        render={(t) => LOAD_TYPE_LABELS[t as LoadType]}
      />
      <View className="mt-4 flex-row items-center justify-between">
        <Text className="text-gray-700">Unilateral (logged per side)</Text>
        <Switch accessibilityLabel="Unilateral" value={input.unilateral} onValueChange={(unilateral) => set({ unilateral })} />
      </View>
      <Text className="mt-4 text-gray-700">Notes</Text>
      <TextInput
        accessibilityLabel="Notes"
        value={input.notes}
        onChangeText={(notes) => set({ notes })}
        multiline
        className="rounded-lg border border-gray-400 px-3 py-2"
      />
      {withPhoto && (
        <View className="mt-4">
          <Text className="text-gray-700">Photo</Text>
          {input.photoUri ? (
            <Image accessibilityLabel="Exercise photo" source={{ uri: input.photoUri }} style={{ width: "100%", aspectRatio: 1.4 }} />
          ) : null}
          <View className="flex-row">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void pickExercisePhoto().then((photoUri) => photoUri && set({ photoUri }));
              }}
              className="mr-4 py-1"
            >
              <Text className="text-blue-700">{input.photoUri ? "Change photo" : "Add photo"}</Text>
            </Pressable>
            {input.photoUri ? (
              <Pressable accessibilityRole="button" onPress={() => set({ photoUri: null })} className="py-1">
                <Text className="text-blue-700">Remove photo</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}
      {problem ? <Text className="mt-4 text-red-700">{problem}</Text> : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          const problems = metadataProblems(input);
          if (problems.length > 0) {
            setProblem(`Needs ${problems.map((p) => p.replace(/^no /, "a ")).join(" and ")}.`);
            return;
          }
          onSubmit(input);
        }}
        className="my-6 items-center rounded-lg bg-black px-8 py-3"
      >
        <Text className="text-white">{submitLabel}</Text>
      </Pressable>
    </ScrollView>
  );
}
