import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { hardSetCount } from "../domain/session-report";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { ExercisePhoto, ExerciseThumb } from "./ExercisePhoto";
import { liveSessionHref } from "./liveSession";
import { formatDate } from "./sessionFormat";
import { useOnForeground } from "./useFocusedRead";
import { sessionStoreOf } from "./session/sessionStore";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { RoundButton } from "./ui/RoundButton";
import { Screen, ScreenList } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { WeekStrip } from "./WeekStrip";

/** Clear over the photo's upper half, and the card's own colour where its text begins. */
const FADE = `linear-gradient(${colors.surface}00 20%, ${colors.surface}E6 65%, ${colors.surface} 100%)`;

const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const planText = (slots: readonly { sets: number }[]) =>
  `${counted(slots.length, "Exercise")} · ${counted(
    slots.reduce((n, { sets }) => n + sets, 0),
    "set",
  )}`;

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
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const justOpened = useRef(true);
  // Discarding deletes the Session and its Set Logs for good, so it asks first.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const refresh = useCallback(() => {
    setNext(api.getNextUp());
    setUnfinished(api.getUnfinishedSession());
    setSessions(api.listSessions());
    setReviewIsNew(api.hasNewWeeklyReview());
    setOpenedAt(Date.now());
    setConfirmingDiscard(false);
  }, [api]);
  useFocusEffect(
    useCallback(() => {
      // The focus the screen opens with follows its first render, which has just read it all.
      if (!justOpened.current) refresh();
      justOpened.current = false;
    }, [refresh]),
  );
  // Left in focus over Monday, the badge and the week are of the one before until the app is read again.
  useOnForeground(
    useCallback(() => {
      setReviewIsNew(api.hasNewWeeklyReview());
      setOpenedAt(Date.now());
    }, [api]),
  );
  const nextTemplate = next?.workoutTemplate ?? null;
  const setLogCount = unfinished?.exercises.reduce((n, e) => n + e.setLogs.length, 0) ?? 0;

  const resume = unfinished && (
    <Card>
      <View className="flex-row items-center gap-3">
        {unfinished.exercises[0] && <ExerciseThumb exerciseId={unfinished.exercises[0].exerciseId} />}
        <View className="flex-1">
          <SectionHeader title={unfinished.title} />
          <Text className="font-body text-body text-text-muted">Unfinished Session</Text>
        </View>
      </View>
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
        <View className="flex-row items-center gap-2">
          <View className="flex-1">
            <Button
              variant="primary"
              size="large"
              label="Continue"
              name={unfinished.title}
              onPress={() => router.push(liveSessionHref(unfinished.id))}
            />
          </View>
          <RoundButton
            look="danger"
            icon="trash-can-outline"
            accessibilityLabel={`Discard ${unfinished.title}`}
            onPress={() => setConfirmingDiscard(true)}
          />
        </View>
      )}
    </Card>
  );

  const freestyle = (variant: "primary" | "secondary") => (
    <Button variant={variant} label="Start freestyle" onPress={() => router.push("/sessions/start")} />
  );

  const slots = nextTemplate ? api.listExerciseSlots(nextTemplate.id) : [];
  const nextUp =
    next && nextTemplate ? (
      <View className="gap-2">
        <View className="overflow-hidden rounded-card bg-surface">
          {slots[0] && (
            <View className="absolute left-0 right-0 top-0 h-72">
              <ExercisePhoto exerciseId={slots[0].exerciseId} />
              {/* The photo goes over into the card, so that what is written on it is read. */}
              <View style={{ backgroundImage: FADE }} className="absolute inset-0" />
            </View>
          )}
          <View className={`gap-1 p-5 ${slots[0] ? "pt-44" : ""}`}>
            <Text accessibilityRole="header" className="font-strong text-body text-text">
              Next Up
            </Text>
            <Text testID="next-up" className="font-display text-timer text-text">
              {nextTemplate.name}
            </Text>
            <Text className="pb-3 font-body text-body text-text-muted">
              {[slots.length > 0 ? planText(slots) : "No Exercise Slots yet", next.program.name].join(" · ")}
            </Text>
            <Button
              variant="primary"
              size="large"
              label="Start"
              name={nextTemplate.name}
              onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: nextTemplate.id } })}
            />
          </View>
        </View>
        {freestyle("secondary")}
      </View>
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
      <ScreenList
        data={sessions}
        keyExtractor={(session) => session.id}
        ListHeaderComponent={
          <View className="gap-4">
            {resume ?? nextUp}
            <WeekStrip sessions={sessions} now={openedAt} />
            <ListRow
              icon="calendar-check-outline"
              title="Weekly Review"
              accessibilityLabel={reviewIsNew ? "Weekly Review, new" : "Weekly Review"}
              trailing={reviewIsNew ? <Text className="font-strong text-caption text-info">New</Text> : undefined}
              onPress={() => router.push("/weekly-review")}
            />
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
              leading={item.exercises[0] && <ExerciseThumb exerciseId={item.exercises[0].exerciseId} />}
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
