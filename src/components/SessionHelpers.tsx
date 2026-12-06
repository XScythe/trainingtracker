import { Modal, ScrollView, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { GymProfileSettings } from "../domain/gym-profile";
import { describePlateLoad, plateCalculator, type PlateLoad } from "../domain/plates";
import { formatWeight, type WeightUnit } from "../domain/units";
import type { WarmUpSet } from "../domain/warm-up";
import { Action } from "./Action";
import { ExerciseImageLoop } from "./ExerciseImageLoop";

const weightText = (kg: number, unit: WeightUnit) => `${formatWeight(kg, unit)} ${unit}`;
const plateLoadText = (load: PlateLoad, unit: WeightUnit) => `${weightText(load.totalKg, unit)}: ${describePlateLoad(load, unit)}`;

/** The plates per side for the target load of a barbell set, or, when they can't make it, the nearest loads they can. */
export function PlateCalculatorPanel({
  targetKg,
  profile,
  unit,
}: {
  targetKg: number | null;
  profile: GymProfileSettings;
  unit: WeightUnit;
}) {
  if (targetKg === null || !(targetKg > 0)) return <Text className="py-1 text-gray-600">Enter a load to see the plates.</Text>;
  const result = plateCalculator(profile, targetKg);
  if (result.kind === "exact") return <Text className="py-1 text-base">{plateLoadText(result.load, unit)}</Text>;
  return (
    <View className="py-1">
      <Text className="text-base">{`Can't make ${weightText(targetKg, unit)} exactly.`}</Text>
      <Text>
        {result.below
          ? `Nearest below ${plateLoadText(result.below, unit)}`
          : `Nothing lighter: the bar weighs ${weightText(profile.barbellKg, unit)}.`}
      </Text>
      <Text>{result.above ? `Nearest above ${plateLoadText(result.above, unit)}` : "Nothing heavier with your plates."}</Text>
    </View>
  );
}

/** Warm-up sets ramping to the working load, to insert as warm-up Set Logs. */
export function WarmUpPanel({
  workingKg,
  sets,
  unit,
  name,
  onInsert,
}: {
  workingKg: number | null;
  sets: WarmUpSet[];
  unit: WeightUnit;
  name: string;
  onInsert: () => void;
}) {
  if (workingKg === null || !(workingKg > 0)) return <Text className="py-1 text-gray-600">Enter the working load to see warm-ups.</Text>;
  if (sets.length === 0) return <Text className="py-1 text-gray-600">No warm-up sets suggested for this load.</Text>;
  return (
    <View className="py-1">
      {sets.map((s) => (
        <Text key={`${s.loadKg}-${s.reps}`} testID="warm-up-suggestion" className="text-base">
          {`${weightText(s.loadKg, unit)} × ${s.reps} ${s.reps === 1 ? "rep" : "reps"}`}
        </Text>
      ))}
      <Action label="Insert warm-ups" name={name} onPress={onInsert} />
    </View>
  );
}

/** An Exercise's images, instructions and cues over the Session, closed to return to the same set. */
export function DemoSheet({ exercise, visible, onClose }: { exercise: Exercise; visible: boolean; onClose: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <ScrollView className="flex-1 bg-white" contentContainerClassName="p-4">
        <Text accessibilityRole="header" className="text-2xl font-bold">
          {exercise.name}
        </Text>
        <Action label="Close demo" name={exercise.name} onPress={onClose} />
        <ExerciseImageLoop exerciseId={exercise.id} />
        {exercise.notes ? (
          <>
            <Text className="mt-4 font-semibold">Notes</Text>
            <Text>{exercise.notes}</Text>
          </>
        ) : null}
        <Text className="mt-4 font-semibold">Cues</Text>
        {exercise.cues.map((cue, i) => (
          <Text key={i} className="mt-1">
            • {cue}
          </Text>
        ))}
        <Text className="mt-4 font-semibold">Instructions</Text>
        {exercise.instructions.map((step, i) => (
          <Text key={i} className="mt-1">
            {i + 1}. {step}
          </Text>
        ))}
      </ScrollView>
    </Modal>
  );
}
