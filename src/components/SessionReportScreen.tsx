import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { sessionInsights } from "../domain/best-practice-checks";
import { comparableSessions, sessionReport, totalsChange, type ExerciseReport } from "../domain/session-report";
import { weekStart } from "../domain/weekly-analytics";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { checkedExercises, Insights } from "./Insights";
import { SessionEffort } from "./SessionEffort";
import { SessionPersonalRecords } from "./SessionPersonalRecords";
import { SessionReportExercise } from "./SessionReportExercise";
import { SessionTotals } from "./SessionTotals";
import { cardioLogText, formatDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { ListRow } from "./ui/ListRow";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** The row's Exercise, with its Load Type when the same Exercise has another row to tell it from. */
function rowTitle(row: ExerciseReport, rows: readonly ExerciseReport[]): string {
  const name = row.exerciseName ?? row.exerciseId;
  return rows.some((r) => r !== row && r.exerciseId === row.exerciseId) ? `${name} · ${LOAD_TYPE_LABELS[row.loadType]}` : name;
}

/**
 * The Session Report of a finished Session: what it totalled and how each Exercise did against the last time, with the way
 * to comparing it and to editing it.
 */
export function SessionReportScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  // Its Set Logs can be edited from here, so it is read again on return.
  useFocusEffect(useCallback(() => setSession((shown) => api.getSession(sessionId) ?? shown), [api, sessionId]));
  // Bodyweight and assisted volume use the body weight of the Session's day; before the first Weigh-in it is unknown.
  const previous = api.getPreviousSession(sessionId);
  const change = previous && totalsChange(session, previous, (time) => api.getBodyWeightKg(time));
  const report = sessionReport(session, previous, api.getBodyWeightKg(session.startedAt));
  // Without a Session before it, only a later one is left to compare with, so the years before are never read.
  const comparable = previous !== null || comparableSessions(session, api.listSessions({ from: session.startedAt })).length > 0;
  const readInsights = useCallback(() => {
    const targets = api.getActiveTargets();
    if (!targets) return null;
    const read = api.getSession(sessionId)!;
    // The Insights on a Session are about it and the totals of its week.
    const firstWeekday = api.getFirstWeekday();
    const week = { from: weekStart(read.startedAt, firstWeekday), before: weekStart(read.startedAt, firstWeekday, -1) };
    const record = {
      sessions: api.listSessions(week),
      weighIns: api.listWeighIns(),
      exerciseOf: checkedExercises(api),
      targets,
      firstWeekday,
    };
    return sessionInsights(record, read, Date.now());
  }, [api, sessionId]);
  const [insights, setInsights] = useState(readInsights);
  // Coming back from Settings shows what the settings chosen there make of the Session.
  useFocusEffect(useCallback(() => setInsights(readInsights()), [readInsights]));

  return (
    <Screen
      footer={
        <Button variant="primary" size="large" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo("/"))} />
      }
    >
      <View>
        <SectionHeader
          variant="title"
          title={session.title}
          action={
            session.endedAt !== null && (
              <RoundButton
                look="plain"
                icon="pencil-outline"
                accessibilityLabel="Edit Session"
                onPress={() => router.push({ pathname: "/history/[id]", params: { id: sessionId } })}
              />
            )
          }
        />
        <Text className="font-body text-caption text-text-muted">{formatDate(session.startedAt)}</Text>
      </View>
      <SessionTotals report={report} cardioLogs={session.cardioLogs} change={change} unit={unit} />
      <SessionPersonalRecords sessionId={sessionId} exercises={session.exercises} cardioLogs={session.cardioLogs} />
      {session.endedAt !== null && <SessionEffort session={session} onAnswer={() => setSession(api.getSession(sessionId)!)} />}
      <View className="gap-2">
        {report.exercises.map((exercise) => (
          <SessionReportExercise
            key={`${exercise.exerciseId}:${exercise.loadType}`}
            exercise={exercise}
            title={rowTitle(exercise, report.exercises)}
            setLogs={session.exercises
              .filter((e) => e.exerciseId === exercise.exerciseId && e.loadType === exercise.loadType)
              .flatMap((e) => e.setLogs)}
            unit={unit}
          />
        ))}
        {session.cardioLogs.map((log) => (
          <ListRow key={log.id} testID="report-cardio" icon="heart-pulse" title={cardioLogText(log, unit)} />
        ))}
      </View>
      {session.endedAt !== null && comparable && (
        <Button
          label="Compare"
          name={session.title}
          icon="compare-horizontal"
          onPress={() => router.push({ pathname: "/history/compare/[id]", params: { id: sessionId } })}
        />
      )}
      <Insights title="Insights" insights={insights} empty="No Insights for this Session." />
    </Screen>
  );
}
