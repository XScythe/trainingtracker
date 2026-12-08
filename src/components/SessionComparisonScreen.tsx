import { useState } from "react";
import { Text, View } from "react-native";
import { comparableSessions, compareSessions, type ComparedPerformance, type ComparisonRow, type Verdict } from "../domain/session-report";
import { measureFor } from "../domain/set-prescription";
import { formatDistance, formatWeight, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { formatSessionDate } from "./sessionFormat";
import { LOAD_NAME } from "./SessionReportScreen";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const AMOUNT_NAME = { reps: "Reps", seconds: "Seconds", km: "Distance" } as const;
const NONE = "–";

interface Measured {
  label: string;
  earlier: string;
  later: string;
  verdict: Verdict | null;
}

/** The lines of one Exercise: only the measures at least one of the Sessions has. */
function measuredLines(row: ComparisonRow, unit: WeightUnit): Measured[] {
  const measure = measureFor(row.loadType);
  const kg = (value: number) => `${formatWeight(value, unit)} ${unit}`;
  const line = (
    label: string,
    value: (p: ComparedPerformance) => number | null,
    text: (value: number) => string,
    verdict: Verdict | null,
  ): Measured[] => {
    const [earlier, later] = [row.earlier, row.later].map((p) => (p ? value(p) : null));
    if (earlier === null && later === null) return [];
    return [{ label, earlier: earlier === null ? NONE : text(earlier), later: later === null ? NONE : text(later), verdict }];
  };
  return [
    ...line("Hard Sets", (p) => p.hardSets, String, row.verdicts?.hardSets ?? null),
    ...line(LOAD_NAME[row.loadType] ?? "Load", (p) => p.loadKg, kg, row.verdicts?.load ?? null),
    ...line(
      AMOUNT_NAME[measure],
      (p) => p.amount,
      (value) => (measure === "km" ? formatDistance(value, unit) : String(value)),
      row.verdicts?.amount ?? null,
    ),
    ...line("Volume", (p) => p.volumeKg, kg, row.verdicts?.volumeKg ?? null),
  ];
}

/** A Session beside another of its Workout Template, the earlier on the left, each Exercise's later figures called better or worse. */
export function SessionComparisonScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  const session = api.getSession(sessionId)!;
  const others = comparableSessions(session, api.listSessions());
  // The one before it; the first of its template has none, so the one after it.
  const [otherId, setOtherId] = useState(() => api.getPreviousSession(sessionId)?.id ?? others.at(-1)?.id);
  const other = others.find((s) => s.id === otherId);

  if (!other) {
    return (
      <Screen>
        <EmptyState
          icon="compare-horizontal"
          title="Nothing to compare with"
          message="Only Sessions of the same Workout Template can be compared."
        />
      </Screen>
    );
  }

  // Body weight is unknown until Weigh-ins exist, as in the Session Report.
  const { earlier, later, rows } = compareSessions(session, other, null);
  /** The date, with the time when another Session offered was on the same day. */
  const nameOf = (startedAt: number) => {
    const date = formatSessionDate(startedAt);
    const sameDay = others.filter((s) => formatSessionDate(s.startedAt) === date).length > 1;
    return sameDay ? `${date} ${new Date(startedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : date;
  };
  const title = (row: ComparisonRow) => {
    const name = row.exerciseName ?? row.exerciseId;
    return rows.some((r) => r !== row && r.exerciseId === row.exerciseId) ? `${name} · ${LOAD_TYPE_LABELS[row.loadType]}` : name;
  };

  return (
    <Screen>
      <SectionHeader title={`${session.title} · ${formatSessionDate(session.startedAt)}`} />
      <Text className="font-body text-caption text-text-muted">Compare with</Text>
      <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
        {others.map((s) => (
          <Chip key={s.id} label={nameOf(s.startedAt)} selected={s.id === other.id} onPress={() => setOtherId(s.id)} />
        ))}
      </View>
      <View testID="comparison-dates" className="flex-row gap-2 px-4">
        <View className="flex-1" />
        <Text className="w-20 text-right font-strong text-caption text-text">{formatSessionDate(earlier.startedAt)}</Text>
        <Text className="w-20 text-right font-strong text-caption text-text">{formatSessionDate(later.startedAt)}</Text>
        <View className="w-14" />
      </View>
      {rows.length === 0 && <EmptyState icon="compare-horizontal" title="No Hard Sets in either Session" />}
      {rows.map((row) => (
        <Card key={`${row.exerciseId}:${row.loadType}`}>
          <SectionHeader title={title(row)} />
          {measuredLines(row, unit).map((m) => (
            <View
              key={m.label}
              testID="comparison-row"
              accessible
              accessibilityLabel={`${m.label}: ${m.earlier}, then ${m.later}${m.verdict ? `, ${m.verdict}` : ""}`}
              className="flex-row items-baseline gap-2"
            >
              <Text className="flex-1 font-body text-caption text-text-muted">{m.label}</Text>
              <Text className="w-20 text-right font-body text-body text-text">{m.earlier}</Text>
              <Text className="w-20 text-right font-strong text-body text-text">{m.later}</Text>
              <Text
                className={`w-14 text-right font-strong text-caption ${
                  m.verdict === "better" ? "text-accent" : m.verdict === "worse" ? "text-warning" : "text-text-muted"
                }`}
              >
                {m.verdict}
              </Text>
            </View>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
