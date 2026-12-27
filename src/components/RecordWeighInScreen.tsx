import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { formatWeight } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { formatDate } from "./sessionFormat";
import { colors } from "../theme";
import { Icon } from "./ui/Icon";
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
        <View
          accessible
          accessibilityLabel={`Last Weigh-in: ${formatWeight(last.weightKg, unit)} ${unit} on ${formatDate(last.recordedAt)}`}
          className="flex-row items-center gap-2"
        >
          <Icon name="history" size={20} color={colors["text-muted"]} />
          <Text className="flex-1 font-body text-body text-text-muted">
            {`${formatWeight(last.weightKg, unit)} ${unit} · ${formatDate(last.recordedAt)}`}
          </Text>
        </View>
      )}
    </WeighInForm>
  );
}
