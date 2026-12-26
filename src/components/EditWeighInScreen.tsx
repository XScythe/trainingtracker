import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { formatWeight } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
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
  return (
    <WeighInForm
      initial={weighIn}
      onSave={(input) => {
        api.updateWeighIn(weighIn.id, input);
        done();
      }}
    >
      {confirmingDelete ? (
        <Card>
          <Text className="font-body text-body text-danger">
            {`Delete the Weigh-in of ${formatWeight(weighIn.weightKg, unit)} ${unit}? This cannot be undone.`}
          </Text>
          <Button
            variant="danger"
            label="Delete"
            name="Weigh-in"
            onPress={() => {
              api.deleteWeighIn(weighIn.id);
              done();
            }}
          />
          <Button label="Keep" name="Weigh-in" onPress={() => setConfirmingDelete(false)} />
        </Card>
      ) : (
        <View className="flex-row">
          <Button variant="danger" icon="trash-can-outline" label="Delete" name="Weigh-in" onPress={() => setConfirmingDelete(true)} />
        </View>
      )}
    </WeighInForm>
  );
}
