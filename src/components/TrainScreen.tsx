import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { hardSetCount } from "../domain/session-report";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { liveSessionHref } from "./liveSession";
import { formatDate } from "./sessionFormat";
import { useOnForeground } from "./useFocusedRead";
import { sessionStoreOf } from "./session/sessionStore";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { Icon } from "./ui/Icon";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/**
 * The Train tab's first screen: the Next Up with its Start, or Continue while a Session is unfinished, and below it every
 * finished Session, newest first, each opening its Session Report.
 */
export function TrainScreen() {
  const api = useAppData();
  const router = useRouter();
  const [next, setNext] = useState(() => api.getNextUp());
  const [unfinished, setUnfinished] = useState(() => api.getUnfinishedSession());
  const [sessions, setSessions] = useState(() => api.listSessions());
  const [reviewIsNew, setReviewIsNew] = useState(() => api.hasNewWeeklyReview());
  const justOpened = useRef(true);
  // Discarding deletes the Session and its Set Logs for good, so it asks first.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const refresh = useCallback(() => {
    setNext(api.getNextUp());
    setUnfinished(api.getUnfinishedSession());
    setSessions(api.listSessions());
    setReviewIsNew(api.hasNewWeeklyReview());
    setConfirmingDiscard(false);
  }, [api]);
  useFocusEffect(
    useCallback(() => {
      // The focus the screen opens with follows its first render, which has just read it all.
      if (!justOpened.current) refresh();
      justOpened.current = false;
    }, [refresh]),
  );
  // Left in focus over Monday, the badge is of the week before until the app is read again.
  useOnForeground(useCallback(() => setReviewIsNew(api.hasNewWeeklyReview()), [api]));
  const nextTemplate = next?.workoutTemplate ?? null;
  const setLogCount = unfinished?.exercises.reduce((n, e) => n + e.setLogs.length, 0) ?? 0;

  const resume = unfinished && (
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
              sessionStoreOf(api).closed();
              refresh();
            }}
          />
          <Button label="Keep" name={unfinished.title} onPress={() => setConfirmingDiscard(false)} />
        </>
      ) : (
        <>
          <Button variant="primary" label="Continue" name={unfinished.title} onPress={() => router.push(liveSessionHref(unfinished.id))} />
          <Button variant="danger" label="Discard" name={unfinished.title} onPress={() => setConfirmingDiscard(true)} />
        </>
      )}
    </Card>
  );

  const freestyle = (variant: "primary" | "secondary") => (
    <Button variant={variant} label="Start freestyle" onPress={() => router.push("/sessions/start")} />
  );

  const nextUp =
    next && nextTemplate ? (
      <Card>
        <SectionHeader title="Next Up" />
        <Text testID="next-up" className="font-display text-title text-text">
          {nextTemplate.name}
        </Text>
        <Text className="font-body text-body text-text-muted">{`${next.program.name} · ${next.program.goalProfile}`}</Text>
        <Button
          variant="primary"
          label="Start"
          name={nextTemplate.name}
          onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: nextTemplate.id } })}
        />
        {freestyle("secondary")}
      </Card>
    ) : (
      // Nothing planned: no card around an empty state, and its own button to the way out.
      <View className="gap-2">
        <SectionHeader title="Next Up" />
        <EmptyState
          title="Nothing planned"
          message={next ? `Add a Workout Template to ${next.program.name}.` : "No Next Up yet. Create a Program to get started."}
          action={
            next ? (
              <Button label="Edit Program" onPress={() => router.push({ pathname: "/programs/[id]", params: { id: next.program.id } })} />
            ) : (
              <Button label="Create a Program" onPress={() => router.push("/programs")} />
            )
          }
        />
        {freestyle("primary")}
      </View>
    );

  return (
    <Screen scroll={false}>
      {/* Sessions add up over years, so only those in view are drawn. */}
      <FlatList
        data={sessions}
        keyExtractor={(session) => session.id}
        ListHeaderComponent={
          <View className="gap-4">
            {resume ?? nextUp}
            <Card>
              <ListRow
                icon="calendar-check-outline"
                title="Weekly Review"
                accessibilityLabel={reviewIsNew ? "Weekly Review, new" : "Weekly Review"}
                trailing={reviewIsNew ? <Text className="font-strong text-caption text-info">New</Text> : undefined}
                onPress={() => router.push("/weekly-review")}
              />
            </Card>
            {sessions.length > 0 && <SectionHeader title="Past Sessions" />}
          </View>
        }
        ListEmptyComponent={<EmptyState title="No Sessions yet." />}
        renderItem={({ item }) => {
          const date = formatDate(item.startedAt);
          const hardSets = item.exercises.reduce((n, e) => n + hardSetCount(e.setLogs), 0);
          return (
            <ListRow
              testID="history-session"
              title={item.title}
              subtitle={`${date} · ${hardSets} Hard ${hardSets === 1 ? "Set" : "Sets"}`}
              accessibilityLabel={`Open ${item.title} ${date}`}
              onPress={() => router.push({ pathname: "/sessions/[id]/report", params: { id: item.id } })}
            />
          );
        }}
      />
    </Screen>
  );
}
