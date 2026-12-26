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
import { NumberDisplay } from "./ui/NumberDisplay";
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

/** A past Session's day beneath its month, e.g. "Fri 25", and the month that heads those of one, e.g. "December 2026". */
const dayOf = (time: number) => {
  const date = new Date(time);
  return `${date.toLocaleDateString("en-GB", { weekday: "short" })} ${date.getDate()}`;
};
const monthOf = (time: number) => new Date(time).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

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
  // The Starter Program is built for what onboarding asked: the goal, the experience and the gym.
  const canSuggest = api.getActiveTargets() !== null && api.getActiveGymProfile() !== null;
  const setLogCount = unfinished?.exercises.reduce((n, e) => n + e.setLogs.length, 0) ?? 0;

  const resume = unfinished && (
    <Card>
      <View className="flex-row items-center gap-3">
        {unfinished.exercises[0] && <ExerciseThumb exerciseId={unfinished.exercises[0].exerciseId} />}
        <View className="flex-1">
          <SectionHeader title={unfinished.title} />
          <Text className="font-body text-caption text-warning">Unfinished Session</Text>
          {setLogCount > 0 && <Text className="font-body text-caption text-text-muted">{`${counted(setLogCount, "set")} done`}</Text>}
        </View>
      </View>
      {confirmingDiscard ? (
        <>
          <Text className="font-body text-body text-danger">
            {setLogCount === 0
              ? `Discard ${unfinished.title}? This cannot be undone.`
              : `Discard ${unfinished.title} and its ${setLogCount} ${setLogCount === 1 ? "Set Log" : "Set Logs"}? This cannot be undone.`}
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
              icon="play"
              label="Continue"
              name={unfinished.title}
              onPress={() => router.push(liveSessionHref(unfinished.id))}
            />
          </View>
          <RoundButton
            look="plain"
            icon="trash-can-outline"
            accessibilityLabel={`Discard ${unfinished.title}`}
            onPress={() => setConfirmingDiscard(true)}
          />
        </View>
      )}
    </Card>
  );

  const freestyle = <Button label="Start freestyle" icon="play-outline" onPress={() => router.push("/sessions/start")} />;

  const slots = nextTemplate ? api.listExerciseSlots(nextTemplate.id) : [];
  const nextUp =
    next && nextTemplate ? (
      <View className="gap-2">
        <View className="overflow-hidden rounded-card bg-surface">
          {slots[0] && (
            <View className="absolute left-0 right-0 top-0 h-60">
              <ExercisePhoto exerciseId={slots[0].exerciseId} />
              {/* The photo goes over into the card, so that what is written on it is read. */}
              <View style={{ backgroundImage: FADE }} className="absolute inset-0" />
            </View>
          )}
          <View className={`gap-1 p-5 ${slots[0] ? "pt-32" : ""}`}>
            <Text accessibilityRole="header" className="font-strong text-caption text-text">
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
              icon="play"
              label="Start"
              name={nextTemplate.name}
              onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: nextTemplate.id } })}
            />
          </View>
        </View>
        {freestyle}
      </View>
    ) : (
      <View className="gap-2">
        <Card>
          <View>
            <Text accessibilityRole="header" className="font-strong text-caption text-text-muted">
              Next Up
            </Text>
            <Text className="font-display text-title text-text">Nothing planned yet</Text>
          </View>
          <Text className="font-body text-body text-text-muted">
            {next ? `Add a Workout Template to ${next.program.name}.` : "Take a ready-made Program, or build your own."}
          </Text>
          {next ? (
            <Button
              variant="primary"
              size="large"
              icon="pencil-outline"
              label="Edit Program"
              onPress={() => router.push({ pathname: "/programs/[id]", params: { id: next.program.id } })}
            />
          ) : (
            <>
              {canSuggest && (
                <Button variant="primary" size="large" label="See a Starter Program" onPress={() => router.push("/programs/starter")} />
              )}
              <Button
                variant={canSuggest ? "secondary" : "primary"}
                icon="plus"
                label="Create a Program"
                onPress={() => router.push("/programs")}
              />
            </>
          )}
        </Card>
        {freestyle}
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
            <Card>
              <WeekStrip sessions={sessions} now={openedAt} />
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
        ListEmptyComponent={<EmptyState quiet title="No Sessions yet." />}
        renderItem={({ item, index }) => {
          const before = sessions[index - 1];
          const month = monthOf(item.startedAt);
          const date = formatDate(item.startedAt);
          const hardSets = item.exercises.reduce((n, e) => n + hardSetCount(e.setLogs), 0);
          return (
            <>
              {(!before || monthOf(before.startedAt) !== month) && (
                <Text className="pt-2 font-strong text-caption text-text-muted">{month}</Text>
              )}
              <ListRow
                testID="history-session"
                leading={item.exercises[0] && <ExerciseThumb exerciseId={item.exercises[0].exerciseId} size="small" />}
                title={item.title}
                subtitle={dayOf(item.startedAt)}
                accessibilityLabel={`Open ${item.title} ${date}, ${hardSets} Hard ${hardSets === 1 ? "Set" : "Sets"}`}
                chevron={false}
                trailing={
                  <View className="items-end">
                    <NumberDisplay value={String(hardSets)} size="row" align="end" />
                    <Text className="font-body text-caption text-text-muted">{hardSets === 1 ? "Hard Set" : "Hard Sets"}</Text>
                  </View>
                }
                onPress={() => router.push({ pathname: "/sessions/[id]/report", params: { id: item.id } })}
              />
            </>
          );
        }}
      />
    </Screen>
  );
}
