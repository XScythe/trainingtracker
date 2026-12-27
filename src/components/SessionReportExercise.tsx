import { useState } from "react";
import { Text, View } from "react-native";
import type { ExerciseComparison, ExerciseReport, ReportSetLog, Verdict } from "../domain/session-report";
import { distanceUnitFor, formatDistanceAmount, formatWeight, kg, km, type WeightUnit, formatVolume } from "../domain/units";
import { colors } from "../theme";
import { ChangeMark } from "./ChangeMark";
import { ExerciseThumb } from "./ExercisePhoto";
import { FigureRow, type Figure } from "./FigureRow";
import { changeText, hardSetsText, LOAD_NAME } from "./recordFormat";
import { Icon } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";

/** One measure against last time: as a row, and as the difference alone, "2.5 kg". */
interface Compared extends Figure {
  verdict: Verdict;
  /** What the difference is counted in beside the row's own figures, which say it themselves. */
  counted: string;
}

/**
 * Two figures that read the same are called the same, however little they differ beyond the places shown. `text` is e.g.
 * "Load 62.5 kg, better than 60 kg".
 */
function compared(
  { label, unit, counted }: { label: string; unit?: string; counted: string },
  [now, previous]: [now: number, previous: number],
  format: (value: number) => string,
  verdict: Verdict,
): Compared {
  const shown = format(now) === format(previous) ? "same" : verdict;
  const said = (value: number) => [format(value), unit].filter(Boolean).join(" ");
  return {
    label,
    unit,
    counted,
    value: format(now),
    verdict: shown,
    change: changeText(now - previous, shown, format),
    text: `${label} ${said(now)}, ${shown === "same" ? "same as" : `${shown} than`} ${said(previous)}`,
  };
}

/** The load first, then the amount; each only where the Sessions measured the same thing. */
function comparedFigures(exercise: ExerciseReport, { load, amount }: ExerciseComparison, unit: WeightUnit): Compared[] {
  const figures: Compared[] = [];
  const loadName = LOAD_NAME[exercise.loadType];
  if (load && loadName) {
    const label = { label: loadName, unit, counted: unit };
    figures.push(compared(label, [load.kg, load.previousKg], (value) => formatWeight(kg(value), unit), load.verdict));
  }
  if (amount?.measure === "km") {
    const distance = distanceUnitFor(unit);
    const label = { label: "Distance", unit: distance, counted: distance };
    figures.push(compared(label, [amount.total, amount.previous], (value) => formatDistanceAmount(km(value), unit), amount.verdict));
  } else if (amount) {
    const { measure, total, previous, verdict } = amount;
    const label =
      measure === "seconds"
        ? { label: "Seconds", counted: "s" }
        : { label: "Reps", counted: Math.abs(total - previous) === 1 ? "rep" : "reps" };
    figures.push(compared(label, [total, previous], String, verdict));
  }
  return figures;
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
  const figures = exercise.comparison ? comparedFigures(exercise, exercise.comparison, unit) : [];
  const overall = figures.find(({ verdict }) => verdict !== "same") ?? figures[0];
  const change = overall?.change && `${overall.change} ${overall.counted}`;
  const sets = hardSetsText(setLogs, exercise.loadType, unit) || "No Hard Sets";
  const against =
    overall &&
    (overall.verdict === "same" ? "same as last time" : [change, `${overall.verdict} than last time`].filter(Boolean).join(", "));
  const volume = formatVolume(exercise.volumeKg, unit);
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
          <View className="flex-row items-center gap-2">
            <Text numberOfLines={open ? undefined : 2} className="flex-1 font-strong text-body text-text">
              {title}
            </Text>
            <Icon name={open ? "chevron-up" : "chevron-down"} size={20} color={colors["text-muted"]} />
          </View>
          {/* What was done on the left, how it went against the right edge, on one line however long either is. */}
          <View className="flex-row items-start gap-3">
            <Text style={{ fontVariant: ["tabular-nums"] }} className="flex-1 font-body text-caption text-text-muted">
              {sets}
            </Text>
            {overall && <ChangeMark testID="report-mark" verdict={overall.verdict} text={change} />}
          </View>
        </View>
      </PressArea>
      {open && (
        <View className="px-3 pb-3">
          {figures.map((figure) => (
            <FigureRow key={figure.label} testID="report-comparison" figure={figure} />
          ))}
          {/* A hold and a distance have none. */}
          {exercise.volumeKg > 0 && (
            <FigureRow testID="report-figure" figure={{ label: "Volume", unit, value: volume, text: `Volume ${volume} ${unit}` }} />
          )}
          <FigureRow
            testID="report-figure"
            figure={{ label: "Hard Sets", value: String(exercise.hardSets), text: `Hard Sets ${exercise.hardSets}` }}
          />
        </View>
      )}
    </View>
  );
}
