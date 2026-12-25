import { useMemo, useState } from "react";
import { Image, Text, View } from "react-native";
import type { CustomExerciseInput } from "../data/api";
import { LOAD_TYPES, MOVEMENT_PATTERNS, type LoadType } from "../domain/exercise-enrichment";
import { metadataProblems, withListedEquipment } from "../domain/exercise-metadata";
import { gymProfileEquipmentOptions } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { pickExercisePhoto } from "./exercisePhoto";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";
import { TextField } from "./ui/TextField";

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

/** The chips of one field of an Exercise: one of several, or any of them with `multiple`. */
function Chips({
  label,
  options,
  selected,
  multiple = false,
  onToggle,
  render = (o) => o,
}: {
  label: string;
  options: readonly string[];
  selected: readonly string[];
  multiple?: boolean;
  onToggle: (option: string) => void;
  render?: (option: string) => string;
}) {
  return (
    <View className="gap-1">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((option) => (
          <Chip
            key={option}
            role={multiple ? "checkbox" : "radio"}
            label={render(option)}
            accessibilityLabel={`${label} ${render(option)}`}
            selected={selected.includes(option)}
            onPress={() => onToggle(option)}
          />
        ))}
      </View>
    </View>
  );
}

const toggled = (list: string[], option: string) => (list.includes(option) ? list.filter((m) => m !== option) : [...list, option]);

/**
 * Edits an Exercise's metadata as a whole screen, submitting from its footer; `withPhoto` adds the optional photo of a
 * Custom Exercise. Where no navigation header titles it or leads back, as in a sheet, pass `title` and `onCancel`.
 */
export function ExerciseEditor({
  initial,
  withPhoto,
  submitLabel,
  onSubmit,
  title,
  onCancel,
}: {
  initial: CustomExerciseInput;
  withPhoto: boolean;
  submitLabel: string;
  onSubmit: (input: CustomExerciseInput) => void;
  title?: string;
  onCancel?: () => void;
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

  const submit = () => {
    const problems = metadataProblems(input);
    if (problems.length > 0) {
      setProblem(`Needs ${problems.map((p) => p.replace(/^no /, "a ")).join(" and ")}.`);
      return;
    }
    onSubmit(input);
  };

  return (
    <Screen
      footer={
        <>
          {problem ? <Text className="font-body text-body text-danger">{problem}</Text> : null}
          <Button variant="primary" size="large" label={submitLabel} onPress={submit} />
          {onCancel && <Button label="Cancel" onPress={onCancel} />}
        </>
      }
    >
      {title && <SectionHeader variant="title" title={title} />}
      <TextField label="Name" value={input.name} onChangeText={(name) => set({ name })} />
      <Chips
        label="Movement pattern"
        options={MOVEMENT_PATTERNS}
        selected={[input.movementPattern]}
        onToggle={(p) => set({ movementPattern: p as CustomExerciseInput["movementPattern"] })}
      />
      <Chips
        label="Primary muscles"
        multiple
        options={options.muscles}
        selected={input.primaryMuscles}
        onToggle={(m) => set({ primaryMuscles: toggled(input.primaryMuscles, m) })}
      />
      <Chips
        label="Secondary muscles"
        multiple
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
        multiple
        options={requirementOptions}
        selected={input.requiredEquipment}
        onToggle={(e) => set({ requiredEquipment: toggled(input.requiredEquipment, e) })}
      />
      <Text className="font-body text-caption text-text-muted">
        A Gym Profile needs every selected item, but any one selected bar will do.
      </Text>
      <Chips
        label="Load type"
        options={LOAD_TYPES}
        selected={[input.loadType]}
        onToggle={(t) => set({ loadType: t as LoadType })}
        render={(t) => LOAD_TYPE_LABELS[t as LoadType]}
      />
      <SwitchRow
        label="Unilateral (logged per side)"
        accessibilityLabel="Unilateral"
        value={input.unilateral}
        onValueChange={(unilateral) => set({ unilateral })}
      />
      <TextField label="Notes" value={input.notes} onChangeText={(notes) => set({ notes })} multiline />
      {withPhoto && (
        <Card>
          <Text className="font-body text-caption text-text-muted">Photo</Text>
          {input.photoUri ? (
            <Image
              accessibilityLabel="Exercise photo"
              source={{ uri: input.photoUri }}
              className="rounded-card"
              style={{ width: "100%", aspectRatio: 1.4 }}
            />
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={input.photoUri ? "Change photo" : "Add photo"}
              onPress={() => {
                void pickExercisePhoto().then((photoUri) => photoUri && set({ photoUri }));
              }}
            />
            {input.photoUri ? <Button variant="danger" label="Remove photo" onPress={() => set({ photoUri: null })} /> : null}
          </View>
        </Card>
      )}
    </Screen>
  );
}
