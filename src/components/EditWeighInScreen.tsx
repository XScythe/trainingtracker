import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { formatWeight } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { formatDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { ConfirmSheet } from "./ui/ConfirmSheet";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { WeighInForm } from "./WeighInForm";

/** Changes or deletes one Weigh-in. */
export function EditWeighInScreen({ weighInId }: { weighInId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  // Read once: the screen stays as it is while it closes after deleting.
  const [weighIn] = useState(() => api.getWeighIn(weighInId));
  // Deleting removes the Weigh-in for good, so it asks first.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const done = () => router.dismissTo("/body-weight");

  if (!weighIn) {
    return (
      <Screen>
        <EmptyState icon="scale-bathroom" title="Weigh-in not found" />
      </Screen>
    );
  }
  const weight = `${formatWeight(weighIn.weightKg, unit)} ${unit}`;
  return (
    <WeighInForm
      initial={weighIn}
      onSave={(input) => {
        api.updateWeighIn(weighIn.id, input);
        done();
      }}
    >
      <View className="flex-row">
        <Button variant="danger" icon="trash-can-outline" label="Delete" name="Weigh-in" onPress={() => setConfirmingDelete(true)} />
      </View>
      {confirmingDelete && (
        <ConfirmSheet
          title="Delete this Weigh-in?"
          message={`${weight}, ${formatDate(weighIn.recordedAt)}. This cannot be undone.`}
          confirmLabel="Delete"
          name={`Weigh-in of ${weight}`}
          onClose={() => setConfirmingDelete(false)}
          onConfirm={() => {
            api.deleteWeighIn(weighIn.id);
            done();
          }}
        />
      )}
    </WeighInForm>
  );
}
