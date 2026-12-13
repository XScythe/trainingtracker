import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { REST_ADJUSTMENT_SECONDS } from "../domain/rest-timer";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { restText } from "./SetPrescriptionForm";
import { Card } from "./ui/Card";
import { ListRow } from "./ui/ListRow";

/** The app's settings: the default rest, used by the Rest Timer for an Exercise without a Set Prescription, importing and Exercise Mappings. */
export function SettingsScreen() {
  const api = useAppData();
  const router = useRouter();
  const [rest, setRest] = useState(() => api.getDefaultRestSeconds());
  const change = (seconds: number) => {
    const next = Math.max(0, rest + seconds);
    api.setDefaultRestSeconds(next);
    setRest(next);
  };

  return (
    <View className="flex-1 bg-bg px-4 pt-4">
      <Text testID="default-rest" className="text-lg text-text">
        {`Default rest ${restText(rest)}`}
      </Text>
      <Text className="text-sm text-text-muted">
        Rest after a set of an Exercise without a Set Prescription. 0:00 starts no Rest Timer.
      </Text>
      <View testID="default-rest-controls" className="mt-2 flex-row flex-wrap">
        <Action label="Subtract 15 seconds" name="from the default rest" onPress={() => change(-REST_ADJUSTMENT_SECONDS)} />
        <Action label="Add 15 seconds" name="to the default rest" onPress={() => change(REST_ADJUSTMENT_SECONDS)} />
      </View>
      <View className="mt-6">
        <Card>
          <ListRow icon="file-upload-outline" title="Import from Lyfta" onPress={() => router.push("/import")} />
          <ListRow icon="swap-horizontal" title="Exercise Mappings" onPress={() => router.push("/exercise-mappings")} />
        </Card>
      </View>
    </View>
  );
}
