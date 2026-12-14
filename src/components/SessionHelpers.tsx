import { Modal, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { GymProfileSettings } from "../domain/gym-profile";
import type { HelperTarget } from "../domain/helper-target";
import { describePlateLoad, plateCalculator, type PlateLoad } from "../domain/plates";
import { displayToKg, formatWeight, type Kg, type WeightUnit } from "../domain/units";
import type { WarmUpSet } from "../domain/warm-up";
import { ExerciseImageLoop } from "./ExerciseImageLoop";
import { ReportableView } from "./ReportableView";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const weightText = (kg: Kg, unit: WeightUnit) => `${formatWeight(kg, unit)} ${unit}`;
const plateLoadText = (load: PlateLoad, unit: WeightUnit) => `${weightText(load.totalKg, unit)}: ${describePlateLoad(load, unit)}`;
const BAD_LOAD = "That isn't a load: enter 0 or more";

/** The plates per side for the target load of a barbell set, or, when they can't make it, the nearest loads they can. */
export function PlateCalculatorPanel({ target, profile, unit }: { target: HelperTarget; profile: GymProfileSettings; unit: WeightUnit }) {
  if (target.kind === "none") return <Text className="font-body text-body text-text-muted">Enter a load to see the plates.</Text>;
  if (target.kind === "invalid") return <Text className="font-body text-body text-text-muted">{BAD_LOAD}</Text>;
  // The target is read as shown, so the answer never contradicts the number the user sees.
  const shown = `${target.shown} ${unit}`;
  const result = plateCalculator(profile, displayToKg(target.shown, unit), unit);
  if (result.kind === "exact") {
    return <Text className="font-display text-title text-text">{`${shown}: ${describePlateLoad(result.load, unit)}`}</Text>;
  }
  return (
    <View className="gap-1">
      <Text className="font-strong text-body text-text">{`Can't make ${shown} exactly.`}</Text>
      <Text className="font-body text-body text-text">
        {result.below
          ? `Nearest below ${plateLoadText(result.below, unit)}`
          : `Nothing lighter: the bar weighs ${weightText(profile.barbellKg, unit)}.`}
      </Text>
      <Text className="font-body text-body text-text">
        {result.above ? `Nearest above ${plateLoadText(result.above, unit)}` : "Nothing heavier with your plates."}
      </Text>
    </View>
  );
}

/** Warm-up sets ramping to the working load, to insert as warm-up Set Logs. */
export function WarmUpPanel({
  target,
  sets,
  unit,
  name,
  onInsert,
}: {
  target: HelperTarget;
  sets: WarmUpSet[];
  unit: WeightUnit;
  name: string;
  onInsert: () => void;
}) {
  if (target.kind === "none") return <EmptyState title="Enter the working load to see warm-ups." />;
  if (target.kind === "invalid") return <EmptyState title={BAD_LOAD} />;
  if (sets.length === 0) return <EmptyState title="No warm-up sets suggested for this load." />;
  return (
    <View className="gap-1">
      {sets.map((s) => (
        <Text key={`${s.loadKg}-${s.reps}`} testID="warm-up-suggestion" className="font-body text-body text-text">
          {`${weightText(s.loadKg, unit)} × ${s.reps} ${s.reps === 1 ? "rep" : "reps"}`}
        </Text>
      ))}
      <Button haptic label="Insert warm-ups" name={name} onPress={onInsert} />
    </View>
  );
}

/** An Exercise's images, instructions and cues over the Session, closed to return to the same set. */
export function DemoSheet({ exercise, visible, onClose }: { exercise: Exercise; visible: boolean; onClose: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <ReportableView source={["sessions", "[id]", "demo"]}>
        <Screen topInset footer={<Button size="large" label="Close demo" name={exercise.name} onPress={onClose} />}>
          <SectionHeader variant="title" title={exercise.name} />
          <ExerciseImageLoop exerciseId={exercise.id} />
          {exercise.notes ? (
            <Card>
              <SectionHeader title="Notes" />
              <Text className="font-body text-body text-text">{exercise.notes}</Text>
            </Card>
          ) : null}
          <Card>
            <SectionHeader title="Cues" />
            {exercise.cues.map((cue, i) => (
              <Text key={i} className="font-body text-body text-text">
                • {cue}
              </Text>
            ))}
          </Card>
          <Card>
            <SectionHeader title="Instructions" />
            {exercise.instructions.map((step, i) => (
              <Text key={i} className="font-body text-body text-text">
                {i + 1}. {step}
              </Text>
            ))}
          </Card>
        </Screen>
      </ReportableView>
    </Modal>
  );
}
