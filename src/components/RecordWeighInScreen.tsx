import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { formatWeight } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { formatDate } from "./sessionFormat";
import { WeighInForm } from "./WeighInForm";

/** Records a new Weigh-in, then shows it on the body weight screen. */
export function RecordWeighInScreen() {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [last] = useState(() => api.listWeighIns().at(-1));
  return (
    <WeighInForm
      initial={null}
      startKg={last?.weightKg}
      autoFocus
      onSave={(input) => {
        api.addWeighIn(input);
        router.dismissTo("/body-weight");
      }}
    >
      {last && (
        <Text className="font-body text-body text-text-muted">
          {`Last Weigh-in: ${formatWeight(last.weightKg, unit)} ${unit} on ${formatDate(last.recordedAt)}`}
        </Text>
      )}
    </WeighInForm>
  );
}
