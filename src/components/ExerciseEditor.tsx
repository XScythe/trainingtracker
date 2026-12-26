import { useMemo, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import type { CustomExerciseInput } from "../data/api";
import { LOAD_TYPES, MOVEMENT_PATTERNS, type LoadType } from "../domain/exercise-enrichment";
import { metadataProblems, withListedEquipment } from "../domain/exercise-metadata";
import { gymProfileEquipmentOptions } from "../domain/gym-profile";
import { useAppData } from "./AppDataProvider";
import { pickExercisePhoto } from "./exercisePhoto";
import { LeaveGuard } from "./LeaveGuard";
import { sentence } from "./sessionFormat";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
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

/**
 * One field of an Exercise as a row that says its value and opens the values to choose from: one of several, which closes the sheet, or
 * any of them with `multiple`.
 */
function ChoiceRow({
  label,
  options,
  selected,
  multiple = false,
  note,
  onToggle,
  render = (o) => o,
}: {
  label: string;
  options: readonly string[];
  selected: readonly string[];
  multiple?: boolean;
  /** What is good to know while choosing. */
  note?: string;
  onToggle: (option: string) => void;
  render?: (option: string) => string;
}) {
  const [choosing, setChoosing] = useState(false);
  const close = () => setChoosing(false);
  const value = selected.length > 0 ? sentence(selected.map(render).join(", ")) : "None";
  return (
    <>
      <ListRow title={label} subtitle={value} accessibilityLabel={`${label}: ${value}`} onPress={() => setChoosing(true)} />
      {choosing && (
        <BottomSheet
          title={label}
          onClose={close}
          footer={multiple && <Button variant="primary" size="large" label="Done" onPress={close} />}
        >
          {note && <Text className="font-body text-caption text-text-muted">{note}</Text>}
          <View className="flex-row flex-wrap gap-2 pb-2">
            {options.map((option) => (
              <Chip
                key={option}
                role={multiple ? "checkbox" : "radio"}
                label={sentence(render(option))}
                accessibilityLabel={`${label} ${render(option)}`}
                selected={selected.includes(option)}
                onPress={() => {
                  onToggle(option);
                  if (!multiple) close();
                }}
              />
            ))}
          </View>
        </BottomSheet>
      )}
    </>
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
  // Said once it was refused, for as long as it is so.
  const [refused, setRefused] = useState(false);
  const problems = metadataProblems(input);
  const saved = useRef(false);
  const set = (changes: Partial<CustomExerciseInput>) => setInput((current) => ({ ...current, ...changes }));

  const submit = () => {
    setRefused(true);
    if (problems.length > 0) return;
    saved.current = true;
    onSubmit(input);
  };

  return (
    <Screen
      footer={
        <>
          {refused && problems.length > 0 && (
            <Text accessibilityLiveRegion="polite" className="font-body text-body text-danger">
              {`Needs ${problems.map((p) => p.replace(/^no /, "a ")).join(" and ")}.`}
            </Text>
          )}
          <Button variant="primary" size="large" label={submitLabel} onPress={submit} />
          {onCancel && <Button label="Cancel" onPress={onCancel} />}
        </>
      }
    >
      {!onCancel && <LeaveGuard unsaved={JSON.stringify(input) !== JSON.stringify(initial)} saved={saved} />}
      {title && <SectionHeader variant="title" title={title} />}
      <TextField label="Name" value={input.name} onChangeText={(name) => set({ name })} />
      <Card>
        <SectionHeader title="Muscles" />
        <ChoiceRow
          label="Primary muscles"
          multiple
          options={options.muscles}
          selected={input.primaryMuscles}
          onToggle={(m) => set({ primaryMuscles: toggled(input.primaryMuscles, m) })}
        />
        <ChoiceRow
          label="Secondary muscles"
          multiple
          options={options.muscles}
          selected={input.secondaryMuscles}
          onToggle={(m) => set({ secondaryMuscles: toggled(input.secondaryMuscles, m) })}
        />
        <ChoiceRow
          label="Movement pattern"
          options={MOVEMENT_PATTERNS}
          selected={[input.movementPattern]}
          onToggle={(p) => set({ movementPattern: p as CustomExerciseInput["movementPattern"] })}
        />
      </Card>
      <Card>
        <SectionHeader title="Equipment" />
        <ChoiceRow
          label="Equipment"
          options={equipmentOptions}
          selected={[input.equipment ?? NO_EQUIPMENT]}
          onToggle={(e) => setInput((current) => withListedEquipment(current, e === NO_EQUIPMENT ? null : e))}
        />
        <ChoiceRow
          label="Equipment needed"
          multiple
          note="A Gym Profile needs every selected item, but any one selected bar will do."
          options={requirementOptions}
          selected={input.requiredEquipment}
          onToggle={(e) => set({ requiredEquipment: toggled(input.requiredEquipment, e) })}
        />
      </Card>
      <Card>
        <SectionHeader title="Logging" />
        <ChoiceRow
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
      </Card>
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
