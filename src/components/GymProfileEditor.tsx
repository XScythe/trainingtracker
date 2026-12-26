import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { gymProfileEquipmentOptions, PULL_UP_BAR, type GymProfileSettings, type PlatePair } from "../domain/gym-profile";
import { displayToKg, kg, kgToDisplay, typedNumber, type Kg, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { LeaveGuard } from "./LeaveGuard";
import { NameSheet } from "./NameSheet";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { NumberField } from "./ui/NumberField";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { sentence } from "./sessionFormat";
import { TextField } from "./ui/TextField";

const show = (load: Kg, unit: WeightUnit) => String(Number(kgToDisplay(load, unit).toFixed(2)));
const parse = (text: string, unit: WeightUnit) => {
  const value = Number(text.trim().replace(",", "."));
  return Number.isFinite(value) && value >= 0 ? displayToKg(value, unit) : kg(0);
};
/** A field left blank says nothing, so it changes nothing. */
const unchangedOr = (text: string, initialText: string, initialKg: Kg, unit: WeightUnit) =>
  text === initialText || text.trim() === "" ? initialKg : parse(text, unit);

/** A plate weight and how many pairs of it there are, held as the text of its field. */
interface PlateRow {
  weightKg: Kg;
  pairs: string;
}

/** The plates most gyms have, in each unit, heaviest first. */
const USUAL_PLATES: Record<WeightUnit, readonly number[]> = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lb: [45, 35, 25, 10, 5, 2.5] };
const heaviestFirst = (rows: readonly PlateRow[]) => [...rows].sort((a, b) => b.weightKg - a.weightKg);

/** A row for each plate the gym has, and for those of its kind it has none of. */
function plateRows(plates: readonly PlatePair[], unit: WeightUnit): PlateRow[] {
  const own = plates.map(({ weightKg, pairs }) => ({ weightKg, pairs: String(pairs) }));
  const has = (weight: number) => own.some(({ weightKg }) => show(weightKg, unit) === String(weight));
  // Plates in the other unit's weights would stand beside near doubles of themselves.
  const others = own.length === 0 || USUAL_PLATES[unit].some(has) ? USUAL_PLATES[unit].filter((weight) => !has(weight)) : [];
  return heaviestFirst([...own, ...others.map((weight) => ({ weightKg: displayToKg(weight, unit), pairs: "0" }))]);
}

const platePairs = (rows: readonly PlateRow[]): PlatePair[] =>
  rows.flatMap(({ weightKg, pairs }) => {
    const count = Math.floor(typedNumber(pairs) || 0);
    return count > 0 ? [{ weightKg, pairs: count }] : [];
  });

/** The heaviest most gyms have, in each unit. */
const USUAL_MAX: Record<WeightUnit, { dumbbell: string; machine: string }> = {
  kg: { dumbbell: "50", machine: "100" },
  lb: { dumbbell: "100", machine: "200" },
};

/** More pairs than a bar holds. */
const MAX_PAIRS = 20;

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

/** What a Gym Profile holds, whatever order it was chosen in. */
const comparable = ({ equipment, plates, ...rest }: GymProfileSettings) =>
  JSON.stringify([rest, [...equipment].sort(), [...plates].sort((a, b) => b.weightKg - a.weightKg)]);

/** The Equipment by what it is looked for as; what is in no group comes last, so that a value the library gains is still listed. */
const GROUPS: readonly { title: string; equipment: readonly string[] }[] = [
  { title: "Free weights", equipment: ["barbell", "dumbbell", "e-z curl bar", "kettlebells"] },
  { title: "Machines", equipment: ["cable", "machine"] },
  { title: "Bodyweight", equipment: ["body only", PULL_UP_BAR] },
];
const grouped = (options: readonly string[]) => {
  const known = GROUPS.map(({ title, equipment }) => ({ title, options: equipment.filter((e) => options.includes(e)) }));
  const rest = options.filter((option) => !GROUPS.some(({ equipment }) => equipment.includes(option)));
  return [...known, { title: "Small gear", options: rest }].filter((group) => group.options.length > 0);
};

/**
 * A Gym Profile: its name, its Equipment and the loads that can be made with it. The loads of Equipment it does not have are left out of
 * sight, and kept as they were.
 */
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
  const [plates, setPlates] = useState(() => plateRows(initial.plates, unit));
  const [dumbbellStep, setDumbbellStep] = useState(show(initial.dumbbellIncrementKg, unit));
  const [dumbbellMax, setDumbbellMax] = useState(show(initial.dumbbellMaxKg, unit));
  const [stackStep, setStackStep] = useState(show(initial.machineStackStepKg, unit));
  const [stackMax, setStackMax] = useState(show(initial.machineStackMaxKg, unit));

  const [addingPlate, setAddingPlate] = useState(false);

  const settings: GymProfileSettings = {
    name: name.trim() || "Gym",
    equipment,
    barbellKg: unchangedOr(barbell, show(initial.barbellKg, unit), initial.barbellKg, unit),
    plates: platePairs(plates),
    dumbbellIncrementKg:
      unchangedOr(dumbbellStep, show(initial.dumbbellIncrementKg, unit), initial.dumbbellIncrementKg, unit) || initial.dumbbellIncrementKg,
    dumbbellMaxKg: unchangedOr(dumbbellMax, show(initial.dumbbellMaxKg, unit), initial.dumbbellMaxKg, unit),
    machineStackStepKg:
      unchangedOr(stackStep, show(initial.machineStackStepKg, unit), initial.machineStackStepKg, unit) || initial.machineStackStepKg,
    machineStackMaxKg: unchangedOr(stackMax, show(initial.machineStackMaxKg, unit), initial.machineStackMaxKg, unit),
  };
  const saved = useRef(false);
  // As it would be saved, so that a change taken back is none.
  const [before] = useState(() => comparable(settings));

  const rowOf = (text: string) => plates.find((row) => show(row.weightKg, unit) === show(parse(text, unit), unit));
  const has = (...kinds: string[]) => kinds.some((kind) => equipment.includes(kind));
  const toggle = (option: string) => {
    const adding = !equipment.includes(option);
    // Of zero nothing could be suggested: what most gyms have, to be put right. Taken back with the Equipment, it is no change.
    const filled = (max: string, usual: string, none: boolean) =>
      adding ? (parse(max, unit) === 0 ? usual : max) : none && max === usual ? "0" : max;
    if (option === "dumbbell") setDumbbellMax((max) => filled(max, USUAL_MAX[unit].dumbbell, initial.dumbbellMaxKg === 0));
    if (option === "machine") setStackMax((max) => filled(max, USUAL_MAX[unit].machine, initial.machineStackMaxKg === 0));
    setEquipment((current) => (current.includes(option) ? current.filter((e) => e !== option) : [...current, option]));
  };

  return (
    <Screen
      topInset={title !== undefined}
      footer={
        <Button
          variant="primary"
          size="large"
          label={submitLabel}
          onPress={() => {
            saved.current = true;
            onSubmit(settings);
          }}
        />
      }
    >
      <LeaveGuard unsaved={comparable(settings) !== before} saved={saved} />
      {title !== undefined && <Text className="font-display text-title text-text">{title}</Text>}
      <TextField label="Name" value={name} onChangeText={setName} />
      {grouped(equipmentOptions).map(({ title: group, options }) => (
        <View key={group} className="gap-2">
          <Text className="font-strong text-caption text-text-muted">{group}</Text>
          <View className="flex-row flex-wrap gap-2">
            {options.map((option) => (
              <Chip
                key={option}
                role="checkbox"
                label={sentence(option)}
                accessibilityLabel={option}
                selected={equipment.includes(option)}
                onPress={() => toggle(option)}
              />
            ))}
          </View>
        </View>
      ))}
      {has("barbell", "e-z curl bar") && (
        <Card>
          <SectionHeader title="Barbell" />
          <WeightField label={`Barbell weight (${unit})`} value={barbell} step={steps.barbell} onChange={setBarbell} />
          <Text className="font-body text-caption text-text-muted">Pairs of plates</Text>
          {plates.map((plate) => (
            <NumberField
              key={plate.weightKg}
              inline
              integer
              label={`${show(plate.weightKg, unit)} ${unit}`}
              name="plate pairs"
              value={plate.pairs}
              min={0}
              max={MAX_PAIRS}
              onChange={(pairs) => setPlates((rows) => rows.map((row) => (row.weightKg === plate.weightKg ? { ...row, pairs } : row)))}
            />
          ))}
          <Button icon="plus" label="Another plate" onPress={() => setAddingPlate(true)} />
          {addingPlate && (
            <NameSheet
              title="Another plate"
              label={`Weight (${unit})`}
              submitLabel="Add"
              number
              onClose={() => setAddingPlate(false)}
              problem={(text) => {
                if (parse(text, unit) === 0) return "Enter a weight above 0";
                return rowOf(text) && Number(rowOf(text)!.pairs) > 0 ? "Already in the list" : undefined;
              }}
              onSubmit={(text) => {
                setAddingPlate(false);
                const known = rowOf(text);
                setPlates(
                  known
                    ? plates.map((row) => (row === known ? { ...row, pairs: "1" } : row))
                    : heaviestFirst([...plates, { weightKg: parse(text, unit), pairs: "1" }]),
                );
              }}
            />
          )}
        </Card>
      )}
      {has("dumbbell") && (
        <Card>
          <SectionHeader title="Dumbbells" />
          <WeightField label={`Heaviest dumbbell (${unit})`} value={dumbbellMax} step={steps.dumbbellMax} onChange={setDumbbellMax} />
          <WeightField
            label={`Dumbbell increment (${unit})`}
            value={dumbbellStep}
            min={steps.increment}
            step={steps.increment}
            onChange={setDumbbellStep}
          />
        </Card>
      )}
      {/* A cable's stack is not asked about: nothing is worked out from it. */}
      {has("machine") && (
        <Card>
          <SectionHeader title="Weight stacks" />
          <WeightField label={`Machine stack maximum (${unit})`} value={stackMax} step={steps.stackMax} onChange={setStackMax} />
          <WeightField
            label={`Machine stack step (${unit})`}
            value={stackStep}
            min={steps.increment}
            step={steps.increment}
            onChange={setStackStep}
          />
        </Card>
      )}
    </Screen>
  );
}
