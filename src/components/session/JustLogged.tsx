import { useMemo } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { compareSet } from "../../domain/live-comparison";
import { AMOUNT_STEP, steppedBy, type StepDirection } from "../../domain/load-step";
import { distanceUnitFor, displayToKm, type Kg, type WeightUnit } from "../../domain/units";
import { colors } from "../../theme";
import { ChangeMark } from "../ChangeMark";
import { loadText, recordFigure, recordText } from "../recordFormat";
import { amountLabel, amountText, loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { RoundButton } from "../ui/RoundButton";
import { Scale } from "../ui/Scale";
import { guidanceText } from "./guidanceText";
import { liveRecords, type GuidedSets } from "./sessionSteps";
import type { Past } from "./sessionStore";
import { comparisonTexts, type LoggedRow } from "./setRows";

/** A Personal Record beside its trophy, e.g. "Estimated 1RM 82.5 kg". */
const recordShort = (...record: Parameters<typeof recordFigure>) => {
  const { label, value, unit } = recordFigure(...record);
  return [label, value, unit].filter(Boolean).join(" ");
};

/** Below this height, in dp, the answer's line takes the place of the Personal Record read before it. */
const TALL_ENOUGH = 700;
/** The RIR offered here, which one press says; the set's own sheet has the rest. */
const QUICK_RIRS = [0, 1, 2, 3, 4];
const MOST_QUICK_RIR = 4;

/** What the answer makes of the sets still to do, and the button that puts it into them. */
function Guidance({ guided, unit, name, onFollow }: { guided: GuidedSets; unit: WeightUnit; name: string; onFollow: () => void }) {
  const { typed, rows } = guided;
  const to = typed && ("load" in typed ? `${typed.load} ${unit}` : `${typed.amount} reps`);
  return (
    <View className="flex-row items-center gap-2 pl-1 pt-1">
      <Text testID="set-guidance" accessibilityLiveRegion="polite" className="flex-1 font-body text-body text-text">
        {guidanceText(guided, to)}
      </Text>
      {to && rows.length > 0 && <Button label={`Use ${to}`} name={`after ${name}`} onPress={onFollow} />}
    </View>
  );
}

/** How the set just done is told: what it was, and what is asked of it. */
export interface JustLoggedSet {
  exercise: SessionExercise;
  row: LoggedRow;
  guided: GuidedSets | null;
  past: Past;
  session: { sessionId: string; startedAt: number; bodyWeightKg: Kg | null };
  unit: WeightUnit;
  /** Puts right how much was done, in the set's measure. */
  onAmount: (amount: number) => void;
  onRir: (rir: number | null) => void;
  onFollow: (guided: GuidedSets) => void;
  /** Without it the set is not taken back here. */
  onUndo?: () => void;
  /** Says which Exercise it was, for one of several sets asked about. */
  named?: boolean;
  /** Asks only how much was done, for a set of the same round. */
  brief?: boolean;
}

/**
 * The set just done, as Done logged it: how many reps it really was, put right with − and +, what that is against last time, the
 * Personal Record it set, and how hard it was. The rest follows each answer.
 */
export function JustLogged({
  exercise,
  row,
  guided,
  past,
  session,
  unit,
  onAmount,
  onRir,
  onFollow,
  onUndo,
  named = false,
  brief = false,
}: JustLoggedSet) {
  const { height } = useWindowDimensions();
  const { log } = row;
  const { loadType } = exercise;
  const { sessionId, startedAt, bodyWeightKg } = session;
  const comparison = compareSet({ ...log, loadType }, row.previous ?? null, bodyWeightKg);
  const compared = comparison && comparisonTexts(comparison, unit);
  const [record] = useMemo(
    () => liveRecords(exercise, past, { sessionId, startedAt, bodyWeightKg }).get(log.id) ?? [],
    [exercise, past, sessionId, startedAt, bodyWeightKg, log.id],
  );
  const name = `set ${row.number} ${exerciseNameOf(exercise)}`;
  // The last one stands for every RIR from it up, which the set's own sheet tells apart.
  const said = log.rir === null ? null : Math.min(log.rir, MOST_QUICK_RIR);
  const amount = amountText(log, unit);
  const step = (direction: StepDirection) => {
    const to = steppedBy(Number(amount), AMOUNT_STEP[log.measure], direction);
    onAmount(log.measure === "km" ? displayToKm(to, unit) : to);
  };
  const asked = log.measure === "km" ? `${distanceUnitFor(unit)} done` : `${amountLabel(log.measure, unit)} done`;
  const set = log.setType === "warm-up" ? "Warm-up" : `Set ${row.label}`;
  const load = log.loadKg === null ? null : loadText(log.loadKg, loadType, unit);
  const amountControl = (
    <View className="flex-row items-center">
      <RoundButton look="plain" icon="minus" accessibilityLabel={`Decrease ${asked} ${name}`} onPress={() => step("down")} />
      <Text
        testID="reps-done"
        accessibilityLiveRegion="polite"
        accessibilityLabel={loadAndAmountText(log, loadType, unit)}
        style={{ fontVariant: ["tabular-nums"], minWidth: 52 }}
        className="text-center font-display text-title text-text"
      >
        {amount}
      </Text>
      <RoundButton look="plain" icon="plus" accessibilityLabel={`Increase ${asked} ${name}`} onPress={() => step("up")} />
    </View>
  );
  if (brief)
    return (
      <View testID="just-logged" className="flex-row items-center gap-2 rounded-card bg-surface py-1.5 pl-3 pr-1.5">
        <Text numberOfLines={1} className="flex-1 font-strong text-body text-text">
          {exerciseNameOf(exercise)}
        </Text>
        {amountControl}
      </View>
    );
  return (
    <View testID="just-logged" className="gap-1 rounded-card bg-surface px-3 pb-3 pt-1">
      {/* Which set it was, how it went against last time, and taking it back: all about the whole set. */}
      <View className="flex-row items-center gap-2">
        <Icon name="check-circle" size={20} color={colors.accent} />
        <Text numberOfLines={1} className="shrink font-strong text-body text-text">
          {[named ? exerciseNameOf(exercise) : set, load].filter(Boolean).join(" · ")}
        </Text>
        {compared && (
          <ChangeMark
            testID="set-comparison"
            verdict={comparison.verdict}
            text={compared.short === "same" ? undefined : compared.short}
            accessibilityLabel={`${compared.spoken} against last time`}
          />
        )}
        <View className="flex-1" />
        {onUndo && <RoundButton look="plain" icon="undo-variant" accessibilityLabel={`Undo ${name}`} onPress={onUndo} />}
      </View>
      {record && (guided === null || height >= TALL_ENOUGH) && (
        <View
          testID="set-personal-record"
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Personal Record. ${recordText(record, loadType, unit)}`}
          className="flex-row items-center gap-2 pb-1"
        >
          <Icon name="trophy" size={20} color={colors.accent} />
          <Text numberOfLines={1} className="shrink font-strong text-body text-accent">
            {recordShort(record, loadType, unit)}
          </Text>
        </View>
      )}
      <View className="flex-row items-center justify-between gap-2">
        <Text className="shrink font-body text-body text-text">{asked}</Text>
        {amountControl}
      </View>
      {log.setType !== "warm-up" && log.measure === "reps" && (
        <View className="gap-1.5">
          <Text className="font-body text-body text-text">Reps to spare</Text>
          <Scale
            stages={QUICK_RIRS.map((rir) => ({
              value: rir,
              text: rir === MOST_QUICK_RIR ? `${rir}+` : String(rir),
              accessibilityLabel: `RIR ${rir} ${name}`,
            }))}
            selected={said}
            onChoose={(rir) => onRir(rir === said ? null : rir)}
          />
          {guided && <Guidance guided={guided} unit={unit} name={name} onFollow={() => onFollow(guided)} />}
        </View>
      )}
    </View>
  );
}
