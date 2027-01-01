import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { hardSetCount } from "../domain/session-report";
import { addDays, clockText, daysIntoWeek, plannedDays, weekdayOf, type Day } from "../domain/training-days";
import { reviewWeekStart } from "../domain/weekly-review";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { ExercisePhoto, ExerciseThumb } from "./ExercisePhoto";
import { liveSessionHref } from "./liveSession";
import { MoveSheet } from "./MoveSheet";
import { dayText, fullDayText, weekdayText } from "./plannedDay";
import { cardioTimeText, counted, formatDate, sessionDeletionText, monthText } from "./sessionFormat";
import { onTrainChanged } from "./trainChanged";
import { TrainingDaysSheet } from "./TrainingDaysSheet";
import { useOnForeground } from "./useFocusedRead";
import { lastWeekText } from "./week-range";
import { useStartSession } from "./useStartSession";
import { useWhileUndoable } from "./useUndoableDelete";
import { updateReminder } from "./workoutReminder";
import { sessionStoreOf } from "./session/sessionStore";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { ConfirmSheet } from "./ui/ConfirmSheet";
import { EmptyState } from "./ui/EmptyState";
import { Icon } from "./ui/Icon";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { Screen, ScreenList } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { Snackbar } from "./ui/Snackbar";
import { WeekStrip } from "./WeekStrip";

/** Clear over the photo's upper half, and the card's own colour where its text begins. */
const FADE = `linear-gradient(${colors.surface}00 20%, ${colors.surface}E6 65%, ${colors.surface} 100%)`;

/** How many past Sessions are read at a time: more than fill a screen or are done in a week, and quick to read however many there are. */
const PAGE = 30;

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

/**
 * The Train tab's first screen: the Next Up with its Planned Day and its Start, or Continue while a Session is unfinished, and below it
 * every finished Session, newest first, each opening its Session Report.
 */
export function TrainScreen() {
  const api = useAppData();
  const router = useRouter();
  const startSession = useStartSession();
  const [next, setNext] = useState(() => api.getNextUp());
  const [plan, setPlan] = useState(() => api.getPlannedNextUp());
  const [unfinished, setUnfinished] = useState(() => api.getUnfinishedSession());
  const [sessions, setSessions] = useState(() => api.listSessions({ limit: PAGE }));
  const [reviewIsNew, setReviewIsNew] = useState(() => api.hasNewWeeklyReview());
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const [firstWeekday, setFirstWeekday] = useState(() => api.getFirstWeekday());
  const justOpened = useRef(true);
  // Discarding deletes the Session and its Set Logs for good, so it asks first.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [sheet, setSheet] = useState<"move" | "training-days" | null>(null);
  // The push-back just made, while it can still be taken back: what it said, and the day it was pushed back to before.
  const [moved, setMoved] = useWhileUndoable<{ message: string; workoutTemplateId: string; before: Day | null }>();
  /** What depends on the day it is, and on what the reminder's notification did. */
  const readPlan = useCallback(() => {
    setNext(api.getNextUp());
    setPlan(api.getPlannedNextUp());
    setReviewIsNew(api.hasNewWeeklyReview());
    setOpenedAt(Date.now());
    setFirstWeekday(api.getFirstWeekday());
  }, [api]);
  const refresh = useCallback(() => {
    readPlan();
    setUnfinished(api.getUnfinishedSession());
    // As many as were there, so that a list scrolled down stays where it is.
    setSessions((shown) => api.listSessions({ limit: Math.max(PAGE, shown.length) }));
    setConfirmingDiscard(false);
    setMoved(null);
  }, [api, readPlan, setMoved]);
  useFocusEffect(
    useCallback(() => {
      // The focus the screen opens with follows its first render, which has just read it all.
      if (!justOpened.current) {
        // A Program changed on the way here: its order, its Training Days, which is the active one.
        updateReminder(api);
        refresh();
      }
      justOpened.current = false;
    }, [api, refresh]),
  );
  // Left in focus overnight, the Planned Day, the badge and the week are of the day before until the app is read again.
  useOnForeground(readPlan);
  useEffect(() => onTrainChanged(api, refresh), [api, refresh]);
  const pushBack = ({ workoutTemplate, today, day, usualDay, trainingDays }: NonNullable<typeof plan>, to: Day | null) => {
    api.pushBack(workoutTemplate.id, to);
    updateReminder(api);
    setSheet(null);
    refresh();
    setMoved({
      message: `Moved to ${weekdayText(to ?? usualDay, today)} ${clockText(trainingDays.time)}`,
      workoutTemplateId: workoutTemplate.id,
      before: day === usualDay ? null : day,
    });
  };
  const undo = moved && (
    <Snackbar
      message={moved.message}
      actionLabel="Undo"
      onAction={() => {
        api.pushBack(moved.workoutTemplateId, moved.before);
        updateReminder(api);
        refresh();
      }}
    />
  );
  /** The Planned Days left of this week. */
  const planned = plan
    ? plannedDays(plan.trainingDays.weekdays, plan.day, addDays(plan.today, 6 - daysIntoWeek(weekdayOf(plan.today), firstWeekday)))
    : [];
  const nextTemplate = next?.workoutTemplate ?? null;
  // The Starter Program is built for what onboarding asked: the goal, the experience and the gym.
  const hasPrograms = next === null && api.listPrograms().length > 0;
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
      <View className="flex-row items-center gap-2">
        <View className="flex-1">
          <Button
            variant="primary"
            size="large"
            bare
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
    </Card>
  );

  /** Start is only here while no Session is unfinished, so one that is was started by the first press of two. */
  const start = (workoutTemplateId: string | null) => {
    if (!api.getUnfinishedSession()) startSession(workoutTemplateId);
  };
  const freestyle = <Button label="Start freestyle" icon="play-outline" onPress={() => start(null)} />;

  const slots = nextTemplate ? api.listExerciseSlots(nextTemplate.id) : [];
  const plannedFor = plan && `${dayText(plan.day, plan.today)} ${clockText(plan.trainingDays.time)}`;
  const dayPill = plan && plannedFor && (
    <PressArea
      testID="planned-day"
      accessibilityLabel={`Planned ${plannedFor}, move ${plan.workoutTemplate.name}`}
      className={`flex-row items-center gap-2 self-start rounded-full bg-bg/70 px-4 ${slots[0] ? "absolute left-4 top-4" : "mb-2"}`}
      onPress={() => setSheet("move")}
    >
      <Icon name="calendar-outline" size={18} />
      <Text className="font-strong text-body text-text">{plannedFor}</Text>
    </PressArea>
  );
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
            {dayPill}
            <Text accessibilityRole="header" className="font-strong text-caption text-text">
              Next Up
            </Text>
            <Text testID="next-up" className="font-display text-timer text-text">
              {nextTemplate.name}
            </Text>
            <Text className="pb-3 font-body text-body text-text-muted">
              {[slots.length > 0 ? planText(slots) : "No Exercises yet", next.program.name].join(" · ")}
            </Text>
            <View className="flex-row items-center gap-2">
              <View className="flex-1">
                {slots.length > 0 ? (
                  <Button
                    variant="primary"
                    size="large"
                    bare
                    icon="play"
                    label="Start"
                    name={nextTemplate.name}
                    onPress={() => start(nextTemplate.id)}
                  />
                ) : (
                  <Button
                    variant="primary"
                    size="large"
                    icon="plus"
                    label="Add Exercises"
                    onPress={() => router.push({ pathname: "/workout-templates/[id]", params: { id: nextTemplate.id } })}
                  />
                )}
              </View>
              {plan ? (
                <RoundButton
                  look="plain"
                  icon="calendar-arrow-right"
                  accessibilityLabel={`Push back ${nextTemplate.name} to ${fullDayText(addDays(plan.day, 1))}`}
                  onPress={() => pushBack(plan, addDays(plan.day, 1))}
                />
              ) : (
                <RoundButton
                  look="plain"
                  icon="calendar-blank-outline"
                  accessibilityLabel="Set training days"
                  onPress={() => setSheet("training-days")}
                />
              )}
            </View>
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
            {next
              ? `Add a Workout Template to ${next.program.name}.`
              : hasPrograms
                ? "None of your Programs is active."
                : "Take a ready-made Program, or build your own."}
          </Text>
          {next ? (
            <Button
              variant="primary"
              size="large"
              icon="pencil-outline"
              label="Edit Program"
              onPress={() => router.push({ pathname: "/programs/[id]", params: { id: next.program.id } })}
            />
          ) : hasPrograms ? (
            <Button variant="primary" size="large" label="Choose a Program" onPress={() => router.push("/programs")} />
          ) : (
            <>
              {canSuggest && (
                <Button variant="primary" size="large" label="See a Starter Program" onPress={() => router.push("/programs/starter")} />
              )}
              <Button
                variant={canSuggest ? "secondary" : "primary"}
                icon="plus"
                label="Create a Program"
                onPress={() => router.push("/programs/new")}
              />
            </>
          )}
        </Card>
        {freestyle}
      </View>
    );

  return (
    <Screen scroll={false} footer={undo}>
      {/* Sessions add up over years, so they are read as the list is scrolled, and only those in view are drawn. */}
      <ScreenList
        data={sessions}
        onEndReached={() => {
          const older = api.listSessions({ limit: PAGE, skip: sessions.length });
          if (older.length > 0) setSessions([...sessions, ...older]);
        }}
        keyExtractor={(session) => session.id}
        ListHeaderComponent={
          <View className="gap-4">
            {resume ?? nextUp}
            <Card>
              <WeekStrip sessions={sessions} planned={planned} now={openedAt} firstWeekday={firstWeekday} />
              <ListRow
                icon="calendar-check-outline"
                title="Weekly Review"
                subtitle={lastWeekText(reviewWeekStart(openedAt, firstWeekday))}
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
          const month = monthText(item.startedAt);
          const date = formatDate(item.startedAt);
          const hardSets = item.exercises.reduce((n, e) => n + hardSetCount(e.setLogs), 0);
          // One that was all cardio says how long that was.
          const cardio = hardSets === 0 && item.cardioLogs.length > 0 ? cardioTimeText(item.cardioLogs) : null;
          return (
            <>
              {(!before || monthText(before.startedAt) !== month) && (
                <Text className="pt-2 font-strong text-caption text-text-muted">{month}</Text>
              )}
              <ListRow
                testID="history-session"
                {...(item.exercises[0]
                  ? { leading: <ExerciseThumb exerciseId={item.exercises[0].exerciseId} size="small" /> }
                  : { icon: item.cardioLogs.length > 0 ? ("run" as const) : ("dumbbell" as const) })}
                title={item.title}
                subtitle={dayOf(item.startedAt)}
                accessibilityLabel={`Open ${item.title} ${date}, ${cardio ? `${cardio} of cardio` : `${hardSets} Hard ${hardSets === 1 ? "Set" : "Sets"}`}`}
                chevron={false}
                trailing={
                  <View className="items-end">
                    <NumberDisplay value={cardio ?? String(hardSets)} size="row" align="end" />
                    <Text className="font-body text-caption text-text-muted">
                      {cardio ? "Cardio" : hardSets === 1 ? "Hard Set" : "Hard Sets"}
                    </Text>
                  </View>
                }
                onPress={() => router.push({ pathname: "/sessions/[id]/report", params: { id: item.id } })}
              />
            </>
          );
        }}
      />
      {confirmingDiscard && unfinished && (
        <ConfirmSheet
          title={`Discard ${unfinished.title}?`}
          message={sessionDeletionText(unfinished)}
          confirmLabel="Discard Session"
          name={unfinished.title}
          onClose={() => setConfirmingDiscard(false)}
          onConfirm={() => {
            api.discardSession(unfinished.id);
            sessionStoreOf(api).closed();
            refresh();
          }}
        />
      )}
      {sheet === "move" && plan && (
        <MoveSheet
          plan={plan}
          onMove={(to) => pushBack(plan, to)}
          onTrainingDays={() => setSheet("training-days")}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "training-days" && next && (
        <TrainingDaysSheet
          programId={next.program.id}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null);
            refresh();
          }}
        />
      )}
    </Screen>
  );
}
