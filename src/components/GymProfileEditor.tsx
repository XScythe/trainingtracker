import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { gymProfileEquipmentOptions, type GymProfileSettings, type PlatePair } from "../domain/gym-profile";
import { displayToKg, kg, kgToDisplay, type Kg, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { NumberField } from "./ui/NumberField";
import { Screen } from "./ui/Screen";
import { TextField } from "./ui/TextField";

const show = (load: Kg, unit: WeightUnit) => String(Number(kgToDisplay(load, unit).toFixed(2)));
const parse = (text: string, unit: WeightUnit) => {
  const value = Number(text.trim().replace(",", "."));
  return Number.isFinite(value) && value >= 0 ? displayToKg(value, unit) : kg(0);
};
const unchangedOr = (text: string, initialText: string, initialKg: Kg, unit: WeightUnit) =>
  text === initialText ? initialKg : parse(text, unit);

function formatPlates(plates: PlatePair[], unit: WeightUnit) {
  return plates.map((p) => `${show(p.weightKg, unit)}x${p.pairs}`).join(", ");
}

function parsePlates(text: string, unit: WeightUnit): PlatePair[] {
  return text
    .split(",")
    .map((part) => part.trim().split(/x/i))
    .flatMap(([weight, pairs]) => (weight ? [{ weightKg: parse(weight, unit), pairs: Math.max(1, Math.floor(Number(pairs) || 1)) }] : []))
    .filter((p) => p.weightKg > 0);
}

/** Far above any real plate, dumbbell or stack: only the steppers stop here. */
const MAX_WEIGHT = 100_000;

/**
 * One weight of a Gym Profile, held as the text of its field so that an untouched one keeps its exact kg. `min` is the
 * lowest its steppers write: 0, but for an increment, which Save cannot take as zero.
 */
function WeightField({
  label,
  value,
  min = 0,
  step,
  onChange,
}: {
  label: string;
  value: string;
  min?: number;
  step: number;
  onChange: (v: string) => void;
}) {
  return <NumberField label={label} value={value} onChange={onChange} min={min} max={MAX_WEIGHT} step={step} />;
}

export function GymProfileEditor({
  title,
  initial,
  submitLabel,
  onSubmit,
}: {
  /** Heads the form where there is no navigation header, as in onboarding. */
  title?: string;
  initial: GymProfileSettings;
  submitLabel: string;
  onSubmit: (settings: GymProfileSettings) => void;
}) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  // What a stepper adds or takes away: typical plate, dumbbell and stack increments in each unit.
  const steps =
    unit === "kg"
      ? { barbell: 2.5, increment: 0.5, dumbbellMax: 2.5, stackMax: 5 }
      : { barbell: 5, increment: 1, dumbbellMax: 5, stackMax: 10 };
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
    <Screen
      topInset={title !== undefined}
      footer={
        <Button
          variant="primary"
          size="large"
          label={submitLabel}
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
        />
      }
    >
      {title !== undefined && <Text className="font-display text-title text-text">{title}</Text>}
      <TextField label="Name" value={name} onChangeText={setName} />
      <View className="gap-1">
        <Text className="font-body text-caption text-text-muted">Equipment</Text>
        <View className="flex-row flex-wrap gap-2">
          {equipmentOptions.map((option) => (
            <Chip key={option} role="checkbox" label={option} selected={equipment.includes(option)} onPress={() => toggle(option)} />
          ))}
        </View>
      </View>
      <WeightField label={`Barbell weight (${unit})`} value={barbell} step={steps.barbell} onChange={setBarbell} />
      <TextField
        label={`Plate pairs (${unit} x pairs, e.g. 20x2, 10x2)`}
        accessibilityLabel="Plate pairs"
        value={plates}
        onChangeText={setPlates}
        autoCorrect={false}
      />
      <WeightField
        label={`Dumbbell increment (${unit})`}
        value={dumbbellStep}
        min={steps.increment}
        step={steps.increment}
        onChange={setDumbbellStep}
      />
      <WeightField label={`Heaviest dumbbell (${unit})`} value={dumbbellMax} step={steps.dumbbellMax} onChange={setDumbbellMax} />
      <WeightField
        label={`Machine stack step (${unit})`}
        value={stackStep}
        min={steps.increment}
        step={steps.increment}
        onChange={setStackStep}
      />
      <WeightField label={`Machine stack maximum (${unit})`} value={stackMax} step={steps.stackMax} onChange={setStackMax} />
    </Screen>
  );
}
