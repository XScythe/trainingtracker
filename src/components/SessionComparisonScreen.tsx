import { useState } from "react";
import { Text, View } from "react-native";
import { comparableSessions, compareSessions, type ComparedPerformance, type ComparisonRow, type Verdict } from "../domain/session-report";
import { measureFor } from "../domain/set-prescription";
import { distanceUnitFor, formatDistanceAmount, formatWeight, type Kg, type Km, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { sessionNames } from "./sessionFormat";
import { ChangeMark } from "./ChangeMark";
import { ExerciseThumb } from "./ExercisePhoto";
import { LOAD_NAME } from "./recordFormat";
import { Chip } from "./ui/Chip";
import { ChipRow } from "./ui/ChipRow";
import { EmptyState } from "./ui/EmptyState";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const AMOUNT_NAME = { reps: "Reps", seconds: "Seconds", km: "Distance" } as const;
const NONE = "–";

/** One side of a line as it reads. */
interface Shown {
  value: string;
  unit?: string;
}

interface Measured {
  label: string;
  earlier: Shown;
  later: Shown;
  verdict: Verdict | null;
}

const spoken = ({ value, unit }: Shown) => (unit ? `${value} ${unit}` : value);

/**
 * The lines of one Exercise: only the measures at least one of the Sessions has. Two figures that read the same are called the
 * same, however little they differ beyond the places shown.
 */
function measuredLines(row: ComparisonRow, unit: WeightUnit): Measured[] {
  const measure = measureFor(row.loadType);
  const count = (value: number): Shown => ({ value: String(value) });
  const weight = (kg: Kg): Shown => ({ value: formatWeight(kg, unit), unit });
  const distance = (amount: Km): Shown => ({ value: formatDistanceAmount(amount, unit), unit: distanceUnitFor(unit) });
  const amount = (p: ComparedPerformance) => (p.measure === "km" ? distance(p.amount) : count(p.amount));
  const line = <T,>(
    label: string,
    value: (p: ComparedPerformance) => T | null,
    show: (value: T) => Shown,
    verdict: Verdict | null,
  ): Measured[] => {
    const read = (p: ComparedPerformance | null) => (p ? value(p) : null);
    const showSide = (side: T | null): Shown => (side === null ? { value: NONE } : show(side));
    const [a, b] = [read(row.earlier), read(row.later)];
    if (a === null && b === null) return [];
    const [earlier, later] = [showSide(a), showSide(b)];
    return [{ label, earlier, later, verdict: verdict && spoken(earlier) === spoken(later) ? "same" : verdict }];
  };
  return [
    ...line("Hard Sets", (p) => p.hardSets, count, row.verdicts?.hardSets ?? null),
    ...line(LOAD_NAME[row.loadType] ?? "Load", (p) => p.loadKg, weight, row.verdicts?.load ?? null),
    ...line(AMOUNT_NAME[measure], (p) => p, amount, row.verdicts?.amount ?? null),
    ...line("Volume", (p) => p.volumeKg, weight, row.verdicts?.volumeKg ?? null),
  ];
}

/** A Session beside another of its Workout Template, the earlier on the left, each Exercise's later figures called better or worse. */
export function SessionComparisonScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  // Read once: choosing another Session to compare with changes none of them.
  const [{ session, others }] = useState(() => {
    const shown = api.getSession(sessionId)!;
    return { session: shown, others: comparableSessions(shown, api.listSessions()) };
  });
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

  const { earlier, later, rows } = compareSessions(session, other, (time) => api.getBodyWeightKg(time));
  const names = sessionNames([session, ...others]);
  const nameOf = ({ id }: { id: string }) => names.get(id)!;
  const title = (row: ComparisonRow) => {
    const name = row.exerciseName ?? row.exerciseId;
    return rows.some((r) => r !== row && r.exerciseId === row.exerciseId) ? `${name} · ${LOAD_TYPE_LABELS[row.loadType]}` : name;
  };

  return (
    <Screen>
      <SectionHeader title={`${session.title} · ${nameOf(session)}`} />
      <Text className="font-body text-caption text-text-muted">Compare with</Text>
      <ChipRow label="Compare with">
        {others.map((s) => (
          <Chip key={s.id} label={nameOf(s)} selected={s.id === other.id} onPress={() => setOtherId(s.id)} />
        ))}
      </ChipRow>
      {/* Split like each row, so the headings stand over their figures. */}
      <View testID="comparison-dates" className="flex-row items-end gap-1">
        <View className="w-20" />
        <Text className="flex-1 text-right font-strong text-caption text-text">{nameOf(earlier)}</Text>
        <Text className="flex-1 text-right font-strong text-caption text-text">{nameOf(later)}</Text>
        <View className="w-4" />
      </View>
      {rows.length === 0 && <EmptyState icon="compare-horizontal" title="No Hard Sets in either Session" />}
      {rows.map((row) => (
        <View key={`${row.exerciseId}:${row.loadType}`} className="gap-1 border-t border-border pt-4">
          <View className="mb-1 flex-row items-center gap-3">
            <ExerciseThumb exerciseId={row.exerciseId} size="small" />
            <View className="flex-1">
              <SectionHeader title={title(row)} />
            </View>
          </View>
          {measuredLines(row, unit).map((m) => (
            <View
              key={m.label}
              testID="comparison-row"
              accessible
              accessibilityLabel={`${m.label}: ${nameOf(earlier)} ${spoken(m.earlier)}, ${nameOf(later)} ${spoken(m.later)}${m.verdict ? `, ${m.verdict}` : ""}`}
              className="min-h-9 flex-row items-center gap-1"
            >
              {/* The unit once, with the label, so that the figures stand alone in their columns. */}
              <View className="w-20">
                <Text className="font-body text-caption text-text">{m.label}</Text>
                {(m.earlier.unit ?? m.later.unit) && (
                  <Text className="font-body text-caption text-text-muted">{m.earlier.unit ?? m.later.unit}</Text>
                )}
              </View>
              <View testID="comparison-earlier" className="flex-1">
                <NumberDisplay value={m.earlier.value} size="row" align="end" />
              </View>
              <View testID="comparison-later" className="flex-1">
                <NumberDisplay value={m.later.value} size="row" align="end" />
              </View>
              <View className="w-4">{m.verdict && <ChangeMark verdict={m.verdict} />}</View>
            </View>
          ))}
        </View>
      ))}
    </Screen>
  );
}
