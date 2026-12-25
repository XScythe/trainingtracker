import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { WEIGHT_UNITS, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { ReportableView } from "./ReportableView";
import { Button } from "./ui/Button";
import { ChoiceRow } from "./ui/ChoiceRow";
import { Screen } from "./ui/Screen";

const NAMES: Record<WeightUnit, string> = { kg: "Kilograms", lb: "Pounds" };

function UnitsStep({ onChoose }: { onChoose: (unit: WeightUnit) => void }) {
  const [unit, setUnit] = useState<WeightUnit>("kg");
  return (
    <Screen topInset footer={<Button variant="primary" size="large" label="Continue" onPress={() => onChoose(unit)} />}>
      <Text className="text-center font-display text-title text-text">Which units do you use?</Text>
      <View accessibilityRole="radiogroup" className="gap-2">
        {WEIGHT_UNITS.map((option) => (
          <ChoiceRow
            key={option}
            icon={option === "kg" ? "weight-kilogram" : "weight-pound"}
            label={option}
            detail={NAMES[option]}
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
  const [unit, setUnit] = useState<WeightUnit | null>(() => api.getWeightUnit());

  if (unit) return <>{children}</>;
  return (
    <ReportableView source={["first-run", "units"]}>
      <UnitsStep
        onChoose={(chosen) => {
          api.setWeightUnit(chosen);
          setUnit(chosen);
        }}
      />
    </ReportableView>
  );
}
