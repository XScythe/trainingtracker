import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { gymProfileEquipmentOptions, type GymProfileSettings, type PlatePair } from "../domain/gym-profile";
import { displayToKg, kgToDisplay, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";

const show = (kg: number, unit: WeightUnit) => String(Number(kgToDisplay(kg, unit).toFixed(2)));
const parse = (text: string, unit: WeightUnit) => {
  const value = Number(text.trim().replace(",", "."));
  return Number.isFinite(value) && value >= 0 ? displayToKg(value, unit) : 0;
};
const unchangedOr = (text: string, initialText: string, initialKg: number, unit: WeightUnit) =>
  text === initialText ? initialKg : parse(text, unit);

function formatPlates(plates: PlatePair[], unit: WeightUnit) {
  return plates.map((p) => `${show(p.weightKg, unit)}x${p.pairs}`).join(", ");
}

function parsePlates(text: string, unit: WeightUnit): PlatePair[] {
  return text
    .split(",")
    .map((part) => part.trim().split(/x/i))
    .filter(([weight]) => weight)
    .map(([weight, pairs]) => ({ weightKg: parse(weight, unit), pairs: Math.max(1, Math.floor(Number(pairs) || 1)) }))
    .filter((p) => p.weightKg > 0);
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View className="mt-3">
      <Text className="text-gray-700">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        className="rounded-lg border border-gray-400 px-3 py-2"
      />
    </View>
  );
}

export function GymProfileEditor({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: GymProfileSettings;
  submitLabel: string;
  onSubmit: (settings: GymProfileSettings) => void;
}) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  // The profile's own Equipment stays listed, so a tag no Exercise lists any more can still be removed.
  const equipmentOptions = useMemo(
    () => [...new Set([...gymProfileEquipmentOptions(api.getExerciseFilterOptions().equipment), ...initial.equipment])],
    [api, initial.equipment],
  );
  const [name, setName] = useState(initial.name);
  const [equipment, setEquipment] = useState(initial.equipment);
  const [barbell, setBarbell] = useState(show(initial.barbellKg, unit));
  const [plates, setPlates] = useState(formatPlates(initial.plates, unit));
  const [dumbbellStep, setDumbbellStep] = useState(show(initial.dumbbellIncrementKg, unit));
  const [dumbbellMax, setDumbbellMax] = useState(show(initial.dumbbellMaxKg, unit));
  const [stackStep, setStackStep] = useState(show(initial.machineStackStepKg, unit));
  const [stackMax, setStackMax] = useState(show(initial.machineStackMaxKg, unit));

  const toggle = (option: string) =>
    setEquipment((current) => (current.includes(option) ? current.filter((e) => e !== option) : [...current, option]));

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <Text className="text-gray-700">Name</Text>
      <TextInput accessibilityLabel="Name" value={name} onChangeText={setName} className="rounded-lg border border-gray-400 px-3 py-2" />
      <Text className="mt-4 text-gray-700">Equipment</Text>
      <View className="flex-row flex-wrap">
        {equipmentOptions.map((option) => {
          const on = equipment.includes(option);
          return (
            <Pressable
              key={option}
              accessibilityRole="checkbox"
              accessibilityLabel={option}
              accessibilityState={{ checked: on }}
              onPress={() => toggle(option)}
              className={`mb-2 mr-2 rounded-full border px-3 py-1 ${on ? "border-black bg-black" : "border-gray-400"}`}
            >
              <Text className={on ? "text-white" : "text-black"}>{option}</Text>
            </Pressable>
          );
        })}
      </View>
      <NumberField label={`Barbell weight (${unit})`} value={barbell} onChange={setBarbell} />
      <View className="mt-3">
        <Text className="text-gray-700">{`Plate pairs (${unit} x pairs, e.g. 20x2, 10x2)`}</Text>
        <TextInput
          accessibilityLabel="Plate pairs"
          value={plates}
          onChangeText={setPlates}
          autoCorrect={false}
          className="rounded-lg border border-gray-400 px-3 py-2"
        />
      </View>
      <NumberField label={`Dumbbell increment (${unit})`} value={dumbbellStep} onChange={setDumbbellStep} />
      <NumberField label={`Heaviest dumbbell (${unit})`} value={dumbbellMax} onChange={setDumbbellMax} />
      <NumberField label={`Machine stack step (${unit})`} value={stackStep} onChange={setStackStep} />
      <NumberField label={`Machine stack maximum (${unit})`} value={stackMax} onChange={setStackMax} />
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          onSubmit({
            name: name.trim() || "Gym",
            equipment,
            barbellKg: unchangedOr(barbell, show(initial.barbellKg, unit), initial.barbellKg, unit),
            plates: plates === formatPlates(initial.plates, unit) ? initial.plates : parsePlates(plates, unit),
            dumbbellIncrementKg:
              unchangedOr(dumbbellStep, show(initial.dumbbellIncrementKg, unit), initial.dumbbellIncrementKg, unit) ||
              initial.dumbbellIncrementKg,
            dumbbellMaxKg: unchangedOr(dumbbellMax, show(initial.dumbbellMaxKg, unit), initial.dumbbellMaxKg, unit),
            machineStackStepKg:
              unchangedOr(stackStep, show(initial.machineStackStepKg, unit), initial.machineStackStepKg, unit) ||
              initial.machineStackStepKg,
            machineStackMaxKg: unchangedOr(stackMax, show(initial.machineStackMaxKg, unit), initial.machineStackMaxKg, unit),
          })
        }
        className="my-6 items-center rounded-lg bg-black px-8 py-3"
      >
        <Text className="text-white">{submitLabel}</Text>
      </Pressable>
    </ScrollView>
  );
}
