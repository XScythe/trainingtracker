import { useCallback, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { WEIGHT_UNITS, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { ReportableView } from "./ReportableView";
import { StepBefore } from "./stepBefore";
import { Button } from "./ui/Button";
import { ChoiceRow } from "./ui/ChoiceRow";
import { Screen } from "./ui/Screen";

function UnitsStep({ initial, onChoose }: { initial: WeightUnit; onChoose: (unit: WeightUnit) => void }) {
  const [unit, setUnit] = useState(initial);
  return (
    <Screen topInset footer={<Button variant="primary" size="large" label="Continue" onPress={() => onChoose(unit)} />}>
      <Text className="text-center font-display text-title text-text">Which units do you use?</Text>
      <View accessibilityRole="radiogroup" className="gap-2">
        {WEIGHT_UNITS.map((option) => (
          <ChoiceRow
            key={option}
            icon={option === "kg" ? "weight-kilogram" : "weight-pound"}
            label={option}
            selected={unit === option}
            onPress={() => setUnit(option)}
          />
        ))}
      </View>
    </Screen>
  );
}

export function UnitsGate({ children }: { children: ReactNode }) {
  const api = useAppData();
  const [asking, setAsking] = useState(() => api.getWeightUnit() === null);
  const askAgain = useCallback(() => setAsking(true), []);

  if (!asking) return <StepBefore value={askAgain}>{children}</StepBefore>;
  return (
    <ReportableView source={["first-run", "units"]}>
      <UnitsStep
        initial={api.getWeightUnit() ?? "kg"}
        onChoose={(chosen) => {
          api.setWeightUnit(chosen);
          setAsking(false);
        }}
      />
    </ReportableView>
  );
}
