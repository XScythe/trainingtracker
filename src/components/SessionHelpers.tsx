import type { ReactNode } from "react";
import { Text, View } from "react-native";
import type { GymProfileSettings } from "../domain/gym-profile";
import type { HelperTarget } from "../domain/helper-target";
import { describePlateLoad, plateCalculator, plateWeight, type PlateLoad } from "../domain/plates";
import { displayToKg, formatWeight, type Kg, type WeightUnit } from "../domain/units";
import type { WarmUpSet } from "../domain/warm-up";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";

/** Beside the other helpers, where the live Session looks for it. */
export { DemoSheet } from "./DemoSheet";

const weightText = (kg: Kg, unit: WeightUnit) => `${formatWeight(kg, unit)} ${unit}`;
const plateLoadText = (load: PlateLoad, unit: WeightUnit) => `${weightText(load.totalKg, unit)}: ${describePlateLoad(load, unit)}`;
const BAD_LOAD = "That isn't a load: enter 0 or more";

/** A plate's height as drawn, in dp: the lightest is this high, and the heaviest on the bar twice it. */
const PLATE_HEIGHT = 28;

/** One side of the bar as it is loaded, the heaviest plate at the collar: a disc for each plate, taller the heavier it is. */
function PlateStack({ load, unit, label }: { load: PlateLoad; unit: WeightUnit; label: string }) {
  const heaviest = Math.max(...load.perSide.map(({ weightKg }) => weightKg));
  const plates = load.perSide.flatMap(({ weightKg, count }) => Array.from({ length: count }, () => weightKg));
  return (
    <View accessible accessibilityLabel={label} className="flex-row items-center gap-3">
      <View className="w-24">
        <Text style={{ fontVariant: ["tabular-nums"] }} className="font-display text-heading text-text">
          {weightText(load.totalKg, unit)}
        </Text>
        <Text className="font-body text-caption text-text-muted">{plates.length === 0 ? "Bar only" : "each side"}</Text>
      </View>
      <View className="flex-1 flex-row flex-wrap items-center gap-1">
        {plates.map((weightKg, i) => (
          <View
            key={i}
            style={{ minHeight: PLATE_HEIGHT * (1 + weightKg / heaviest) }}
            className="min-w-9 items-center justify-center rounded-lg bg-surface-raised px-1.5"
          >
            <Text style={{ fontVariant: ["tabular-nums"] }} className="font-strong text-body text-text">
              {plateWeight(weightKg, unit)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The plates per side for the target load of a barbell set, or, when they can't make it, the nearest loads they can. */
export function PlateCalculatorPanel({ target, profile, unit }: { target: HelperTarget; profile: GymProfileSettings; unit: WeightUnit }) {
  if (target.kind === "none") return <Text className="font-body text-body text-text-muted">Enter a load to see the plates.</Text>;
  if (target.kind === "invalid") return <Text className="font-body text-body text-text-muted">{BAD_LOAD}</Text>;
  // The target is read as shown, so the answer never contradicts the number the user sees.
  const shown = `${target.shown} ${unit}`;
  const result = plateCalculator(profile, displayToKg(target.shown, unit), unit);
  if (result.kind === "exact")
    return <PlateStack load={result.load} unit={unit} label={`${shown}: ${describePlateLoad(result.load, unit)}`} />;
  return (
    <View className="gap-2">
      <Text className="font-strong text-body text-text">{`Can't make ${shown} exactly.`}</Text>
      {result.below ? (
        <PlateStack load={result.below} unit={unit} label={`Nearest below ${plateLoadText(result.below, unit)}`} />
      ) : (
        <Text className="font-body text-body text-text-muted">{`Nothing lighter: the bar weighs ${weightText(profile.barbellKg, unit)}.`}</Text>
      )}
      {result.above ? (
        <PlateStack load={result.above} unit={unit} label={`Nearest above ${plateLoadText(result.above, unit)}`} />
      ) : (
        <Text className="font-body text-body text-text-muted">Nothing heavier with your plates.</Text>
      )}
    </View>
  );
}

/** Warm-up sets ramping to the working load, to be led through one by one; once they are, `sets` are those still to do and it ends that. */
export function WarmUpPanel({
  target,
  sets,
  unit,
  name,
  underWay,
  onAdd,
  onSkip,
}: {
  target: HelperTarget;
  sets: WarmUpSet[];
  unit: WeightUnit;
  name: string;
  /** Whether they are in the table already. */
  underWay: boolean;
  onAdd: () => void;
  onSkip: () => void;
}) {
  if (underWay)
    return (
      <WarmUpSteps
        sets={sets}
        unit={unit}
        button={<Button icon="skip-forward-outline" label="Skip warm-ups" name={name} onPress={onSkip} />}
      />
    );
  if (target.kind === "none") return <EmptyState title="Enter the working load to see warm-ups." />;
  if (target.kind === "invalid") return <EmptyState title={BAD_LOAD} />;
  if (sets.length === 0) return <EmptyState title="No warm-up sets suggested for this load." />;
  return <WarmUpSteps sets={sets} unit={unit} button={<Button haptic icon="plus" label="Add warm-ups" name={name} onPress={onAdd} />} />;
}

function WarmUpSteps({ sets, unit, button }: { sets: WarmUpSet[]; unit: WeightUnit; button: ReactNode }) {
  return (
    <View className="gap-2">
      {sets.map((s, i) => (
        <View
          key={`${s.loadKg}-${s.reps}`}
          testID="warm-up-suggestion"
          accessible
          accessibilityLabel={`${weightText(s.loadKg, unit)} × ${s.reps} ${s.reps === 1 ? "rep" : "reps"}`}
          className="flex-row items-baseline gap-3"
        >
          <Text style={{ fontVariant: ["tabular-nums"] }} className="w-6 font-strong text-caption text-text-muted">
            {i + 1}
          </Text>
          <Text style={{ fontVariant: ["tabular-nums"] }} className="w-24 text-right font-display text-heading text-text">
            {weightText(s.loadKg, unit)}
          </Text>
          <Text style={{ fontVariant: ["tabular-nums"] }} className="flex-1 font-display text-heading text-text-muted">
            {`× ${s.reps}`}
          </Text>
        </View>
      ))}
      {button}
    </View>
  );
}
