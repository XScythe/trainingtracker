import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { formatWeeklyChange, trendWeight, weeklyTrendChangeKg } from "../domain/trend-weight";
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
import { WeightChart } from "./WeightChart";

/** The Trend Weight, its weekly change, the chart of Weigh-ins and the Weigh-ins themselves, newest first. */
export function BodyWeightScreen() {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [weighIns, setWeighIns] = useState(() => api.listWeighIns());
  useFocusEffect(useCallback(() => setWeighIns(api.listWeighIns()), [api]));
  const trend = trendWeight(weighIns);
  const latest = trend.at(-1);
  const weeklyChange = weeklyTrendChangeKg(trend);
  // `toReversed` is missing on the phone's runtime.
  const newestFirst = weighIns.reduceRight<typeof weighIns>((list, weighIn) => [...list, weighIn], []);

  const footer = <Button variant="primary" label="Record Weigh-in" onPress={() => router.push("/weigh-ins/new")} />;
  if (!latest) {
    return (
      <Screen footer={footer}>
        <EmptyState icon="scale-bathroom" title="No Weigh-ins yet" message="Record one to start your Trend Weight." />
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
        <Text testID="weekly-change" className="font-body text-body text-text">
          {weeklyChange === null ? "Shown once your Weigh-ins span 7 days." : formatWeeklyChange(weeklyChange, unit)}
        </Text>
        {/* The Goal Profile's target rate, and how this change compares with it, go here. */}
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
