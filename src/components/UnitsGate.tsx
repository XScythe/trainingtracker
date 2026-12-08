import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { WEIGHT_UNITS, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { ReportableView } from "./ReportableView";

function UnitsStep({ onChoose }: { onChoose: (unit: WeightUnit) => void }) {
  const [unit, setUnit] = useState<WeightUnit>("kg");
  return (
    <View className="flex-1 items-center justify-center bg-white p-6">
      <Text className="text-2xl font-bold">Which units do you use?</Text>
      <View className="mt-6 flex-row gap-3">
        {WEIGHT_UNITS.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ selected: unit === option }}
            onPress={() => setUnit(option)}
            className={`rounded-lg border px-6 py-3 ${unit === option ? "border-black bg-black" : "border-gray-400"}`}
          >
            <Text className={unit === option ? "text-white" : "text-black"}>{option}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={() => onChoose(unit)} className="mt-8 rounded-lg bg-black px-8 py-3">
        <Text className="text-white">Continue</Text>
      </Pressable>
    </View>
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
