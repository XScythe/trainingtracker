import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, View } from "react-native";
import { trendWeight } from "../domain/trend-weight";
import { formatWeight } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { formatDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { RateTarget, WeeklyChange } from "./WeeklyChange";
import { WeightChart } from "./WeightChart";

/** The Trend Weight, its weekly change, the chart of Weigh-ins and the Weigh-ins themselves, newest first. */
export function BodyWeightScreen() {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [weighIns, setWeighIns] = useState(() => api.listWeighIns());
  const [targets, setTargets] = useState(() => api.getActiveTargets());
  useFocusEffect(
    useCallback(() => {
      setWeighIns(api.listWeighIns());
      setTargets(api.getActiveTargets());
    }, [api]),
  );
  const trend = trendWeight(weighIns);
  const latest = trend.at(-1);
  // `toReversed` is missing on the phone's runtime.
  const newestFirst = weighIns.reduceRight<typeof weighIns>((list, weighIn) => [...list, weighIn], []);

  const footer = <Button variant="primary" label="Record Weigh-in" onPress={() => router.push("/weigh-ins/new")} />;
  if (!latest) {
    return (
      <Screen footer={footer}>
        <EmptyState icon="scale-bathroom" title="No Weigh-ins yet" message="Record one to start your Trend Weight." />
        {targets && (
          <Card>
            <SectionHeader title="Weekly change" />
            <RateTarget targets={targets} />
          </Card>
        )}
      </Screen>
    );
  }

  const summary = (
    <View className="gap-4 pb-2">
      <Card>
        <NumberDisplay label="Trend Weight" value={formatWeight(latest.trendKg, unit)} unit={unit} size="title" />
      </Card>
      <Card>
        <SectionHeader title="Weekly change" />
        <WeeklyChange trend={trend} targets={targets} unit={unit} />
      </Card>
      <Card>
        <WeightChart weighIns={weighIns} unit={unit} />
      </Card>
      <SectionHeader title="Weigh-ins" />
    </View>
  );

  return (
    <Screen footer={footer} scroll={false}>
      {/* Daily Weigh-ins add up over years, so only those in view are drawn. */}
      <FlatList
        data={newestFirst}
        keyExtractor={(weighIn) => weighIn.id}
        ListHeaderComponent={summary}
        renderItem={({ item }) => (
          <ListRow
            title={`${formatWeight(item.weightKg, unit)} ${unit}`}
            name={`Weigh-in of ${formatDate(item.recordedAt)}`}
            subtitle={formatDate(item.recordedAt)}
            onPress={() => router.push({ pathname: "/weigh-ins/[id]", params: { id: item.id } })}
          />
        )}
      />
    </Screen>
  );
}
