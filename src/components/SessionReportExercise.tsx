import { useState } from "react";
import { Text, View } from "react-native";
import type { ExerciseComparison, ExerciseReport, ReportSetLog, Verdict } from "../domain/session-report";
import { distanceUnitFor, formatDistanceAmount, formatWeight, kg, km, type Kg, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { ChangeMark } from "./ChangeMark";
import { ExerciseThumb } from "./ExercisePhoto";
import { hardSetsText, LOAD_NAME } from "./recordFormat";
import { Icon } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";

const weight = (value: Kg, unit: WeightUnit) => `${formatWeight(value, unit)} ${unit}`;
/** With its sign, a true minus for less. */
const signed = (by: number, text: string) => `${by < 0 ? "−" : "+"}${text}`;

const AMOUNT_NAME = { reps: "Reps", seconds: "Seconds" } as const;

/** One measure against last time: in full, e.g. "Load 62.5 kg, better than 60 kg", and as the difference alone, "+2.5 kg". */
interface ComparisonLine {
  text: string;
  change: string;
  verdict: Verdict;
}

/** Two figures that read the same are called the same, however little they differ beyond the places shown. */
function line(name: string, now: string, previous: string, verdict: Verdict, change: string): ComparisonLine {
  const shown = now === previous ? "same" : verdict;
  return { text: `${name} ${now}, ${shown === "same" ? "same as" : `${shown} than`} ${previous}`, change, verdict: shown };
}

/** The load first, then the amount; each only where the Sessions measured the same thing. */
function comparisonLines(exercise: ExerciseReport, c: ExerciseComparison, unit: WeightUnit): ComparisonLine[] {
  const lines: ComparisonLine[] = [];
  const loadName = LOAD_NAME[exercise.loadType];
  if (c.load && loadName) {
    const { kg: now, previousKg, verdict } = c.load;
    const by = now - previousKg;
    lines.push(line(loadName, weight(now, unit), weight(previousKg, unit), verdict, signed(by, weight(kg(Math.abs(by)), unit))));
  }
  if (c.amount?.measure === "km") {
    const { total, previous, verdict } = c.amount;
    const name = distanceUnitFor(unit);
    const by = total - previous;
    const change = signed(by, `${formatDistanceAmount(km(Math.abs(by)), unit)} ${name}`);
    lines.push(line(name, formatDistanceAmount(total, unit), formatDistanceAmount(previous, unit), verdict, change));
  } else if (c.amount) {
    const { measure, total, previous, verdict } = c.amount;
    const by = Math.abs(total - previous);
    const change = signed(total - previous, `${by} ${measure === "seconds" ? "s" : by === 1 ? "rep" : "reps"}`);
    lines.push(line(AMOUNT_NAME[measure], String(total), String(previous), verdict, change));
  }
  return lines;
}

/**
 * One Exercise of a Session Report as a row: its photo, its Hard Sets, and how it went against last time, which the load decides and,
 * at the same load, the amount. A press shows what that comes from.
 */
export function SessionReportExercise({
  exercise,
  title,
  setLogs,
  unit,
}: {
  exercise: ExerciseReport;
  title: string;
  setLogs: readonly ReportSetLog[];
  unit: WeightUnit;
}) {
  const [open, setOpen] = useState(false);
  const lines = exercise.comparison ? comparisonLines(exercise, exercise.comparison, unit) : [];
  const overall = lines.find(({ verdict }) => verdict !== "same") ?? lines[0];
  const sets = hardSetsText(setLogs, exercise.loadType, unit) || "No Hard Sets";
  const against = overall && (overall.verdict === "same" ? "same as last time" : `${overall.change}, ${overall.verdict} than last time`);
  return (
    <View testID="report-exercise" className="rounded-control bg-surface">
      <PressArea
        accessibilityLabel={[title, sets, against].filter(Boolean).join(", ")}
        expanded={open}
        className="flex-row items-center gap-3 p-3"
        onPress={() => setOpen(!open)}
      >
        <ExerciseThumb exerciseId={exercise.exerciseId} size="small" />
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={open ? undefined : 2} className="font-strong text-body text-text">
            {title}
          </Text>
          <View className="flex-row flex-wrap items-center justify-between gap-x-3">
            <Text style={{ fontVariant: ["tabular-nums"] }} className="shrink font-body text-caption text-text-muted">
              {sets}
            </Text>
            {overall && (
              <ChangeMark testID="report-mark" verdict={overall.verdict} text={overall.verdict === "same" ? "same" : overall.change} />
            )}
          </View>
        </View>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={20} color={colors["text-muted"]} />
      </PressArea>
      {open && (
        <View className="gap-1 px-3 pb-3">
          <Text className="font-body text-body text-text-muted">
            {`${exercise.hardSets} Hard ${exercise.hardSets === 1 ? "Set" : "Sets"} · ${weight(exercise.volumeKg, unit)}`}
          </Text>
          {lines.map(({ text, verdict }) => (
            <Text
              key={text}
              testID="report-comparison"
              className={`font-strong text-body ${verdict === "better" ? "text-accent" : "text-text-muted"}`}
            >
              {text}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}
