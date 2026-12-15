import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text } from "react-native";
import { useAppData } from "../src/components/AppDataProvider";
import { useOnForeground } from "../src/components/useFocusedRead";
import { Button } from "../src/components/ui/Button";
import { Card } from "../src/components/ui/Card";
import { EmptyState } from "../src/components/ui/EmptyState";
import { Icon } from "../src/components/ui/Icon";
import { ListRow } from "../src/components/ui/ListRow";
import { Screen } from "../src/components/ui/Screen";
import { SectionHeader } from "../src/components/ui/SectionHeader";
import { cancelRestEnd } from "../src/notifications/rest-notification";
import { trendWeight } from "../src/domain/trend-weight";
import { formatWeight } from "../src/domain/units";
import { colors } from "../src/theme";

/** @public Consumed by expo-router. */
export default function HomeScreen() {
  const api = useAppData();
  const router = useRouter();
  const [next, setNext] = useState(() => api.getNextUp());
  const [unfinished, setUnfinished] = useState(() => api.getUnfinishedSession());
  const [weighIns, setWeighIns] = useState(() => api.listWeighIns());
  const [reviewIsNew, setReviewIsNew] = useState(() => api.hasNewWeeklyReview());
  const badgeIsFresh = useRef(true);
  const unit = api.getWeightUnit() ?? "kg";
  const trend = trendWeight(weighIns).at(-1);
  // Discarding deletes the Session and its Set Logs for good, so it asks first.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const refresh = useCallback(() => {
    setNext(api.getNextUp());
    setUnfinished(api.getUnfinishedSession());
    setWeighIns(api.listWeighIns());
    // The first focus follows the first render, which read it.
    if (!badgeIsFresh.current) setReviewIsNew(api.hasNewWeeklyReview());
    badgeIsFresh.current = false;
    setConfirmingDiscard(false);
  }, [api]);
  useFocusEffect(refresh);
  // Left in focus over Monday, the badge is of the week before until the app is read again.
  useOnForeground(useCallback(() => setReviewIsNew(api.hasNewWeeklyReview()), [api]));
  const nextTemplate = next?.workoutTemplate ?? null;
  const setLogCount = unfinished?.exercises.reduce((n, e) => n + e.setLogs.length, 0) ?? 0;

  // One primary action: resume what is unfinished, else start the Next Up, else start freestyle.
  const footer = unfinished ? (
    !confirmingDiscard && (
      <Button
        variant="primary"
        label="Resume"
        name={unfinished.title}
        onPress={() => router.push({ pathname: "/sessions/[id]", params: { id: unfinished.id } })}
      />
    )
  ) : (
    <>
      <Button variant={nextTemplate ? "secondary" : "primary"} label="Start freestyle" onPress={() => router.push("/sessions/start")} />
      {nextTemplate && (
        <Button
          variant="primary"
          label="Start"
          name={nextTemplate.name}
          onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: nextTemplate.id } })}
        />
      )}
    </>
  );

  return (
    <Screen footer={footer}>
      {unfinished && (
        <Card>
          <SectionHeader title="Unfinished Session" action={<Icon name="alert-circle-outline" color={colors.warning} />} />
          <Text className="font-body text-body text-text-muted">{unfinished.title}</Text>
          {confirmingDiscard ? (
            <>
              <Text className="font-body text-body text-danger">
                {`Discard ${unfinished.title} and its ${setLogCount} ${setLogCount === 1 ? "Set Log" : "Set Logs"}? This cannot be undone.`}
              </Text>
              <Button
                variant="danger"
                label="Discard Session"
                name={unfinished.title}
                onPress={() => {
                  api.discardSession(unfinished.id);
                  void cancelRestEnd();
                  refresh();
                }}
              />
              <Button label="Keep" name={unfinished.title} onPress={() => setConfirmingDiscard(false)} />
            </>
          ) : (
            <Button variant="danger" label="Discard" name={unfinished.title} onPress={() => setConfirmingDiscard(true)} />
          )}
        </Card>
      )}
      <Card>
        <SectionHeader title="Next Up" />
        {next === null && (
          <EmptyState icon="calendar-blank" title="Nothing planned" message="No Next Up yet. Create a Program to get started." />
        )}
        {next && next.workoutTemplate === null && (
          <Text className="font-body text-body text-text-muted">Add a Workout Template to {next.program.name}.</Text>
        )}
        {next?.workoutTemplate && (
          <>
            <Text testID="next-up" className="font-display text-title text-text">
              {next.workoutTemplate.name}
            </Text>
            <Text className="font-body text-body text-text-muted">{`${next.program.name} · ${next.program.goalProfile}`}</Text>
          </>
        )}
      </Card>
      <Card>
        <ListRow
          icon="scale-bathroom"
          title="Body weight"
          subtitle={trend ? `Trend Weight ${formatWeight(trend.trendKg, unit)} ${unit}` : "No Weigh-ins yet"}
          onPress={() => router.push("/body-weight")}
        />
        <Button label="Record Weigh-in" icon="plus" onPress={() => router.push("/weigh-ins/new")} />
      </Card>
      <Card>
        <ListRow icon="clipboard-list-outline" title="Programs" onPress={() => router.push("/programs")} />
        <ListRow icon="dumbbell" title="Exercises" onPress={() => router.push("/exercises")} />
        <ListRow icon="map-marker-outline" title="Gym Profiles" onPress={() => router.push("/gym-profiles")} />
        <ListRow icon="history" title="History" onPress={() => router.push("/history")} />
        <ListRow
          icon="calendar-check-outline"
          title="Weekly Review"
          accessibilityLabel={reviewIsNew ? "Weekly Review, new" : "Weekly Review"}
          trailing={reviewIsNew ? <Text className="font-strong text-caption text-info">New</Text> : undefined}
          onPress={() => router.push("/weekly-review")}
        />
        <ListRow icon="chart-bar" title="Analytics" onPress={() => router.push("/analytics")} />
        <ListRow icon="cog-outline" title="Settings" onPress={() => router.push("/settings")} />
      </Card>
    </Screen>
  );
}
