import { useMemo } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { compareSet } from "../../domain/live-comparison";
import { AMOUNT_STEP, steppedBy, type StepDirection } from "../../domain/load-step";
import { distanceUnitFor, displayToKm, type Kg, type WeightUnit } from "../../domain/units";
import { recordText } from "../recordFormat";
import { amountLabel, amountText, loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";
import { RoundButton } from "../ui/RoundButton";
import { Scale } from "../ui/Scale";
import { guidanceText } from "./guidanceText";
import { liveRecords, type GuidedSets } from "./sessionSteps";
import type { Past } from "./sessionStore";
import { comparisonTexts, type LoggedRow } from "./setRows";

/** Below this height, in dp, the answer's line takes the place of the Personal Record read before it. */
const TALL_ENOUGH = 700;
/** From this width, in dp, there is room to say what the set is compared with. */
const WIDE_ENOUGH = 380;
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
  const { height, width } = useWindowDimensions();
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
  const wide = width >= WIDE_ENOUGH;
  return (
    <View testID="just-logged" className="gap-1.5 rounded-card bg-surface p-2">
      <View className="flex-row items-center gap-2">
        {onUndo && <RoundButton look="plain" icon="undo-variant" accessibilityLabel={`Undo ${name}`} onPress={onUndo} />}
        <View className={`flex-1 ${onUndo ? "" : "pl-1"}`}>
          <Text numberOfLines={1} adjustsFontSizeToFit={!named} className={`font-strong text-text ${wide ? "text-body" : "text-caption"}`}>
            {named ? exerciseNameOf(exercise) : asked}
          </Text>
          {compared && (
            <Text
              testID="set-comparison"
              accessibilityLabel={`${compared.spoken} against last time`}
              className={`font-strong text-caption ${comparison.verdict === "better" ? "text-accent" : "text-text-muted"}`}
            >
              {!wide ? compared.short : compared.short === "same" ? "Same as last time" : `${compared.short} on last time`}
            </Text>
          )}
        </View>
        <View className="flex-row items-center">
          <RoundButton look="plain" icon="minus" accessibilityLabel={`Decrease ${asked} ${name}`} onPress={() => step("down")} />
          <Text
            testID="reps-done"
            accessibilityLiveRegion="polite"
            accessibilityLabel={loadAndAmountText(log, loadType, unit)}
            style={{ fontVariant: ["tabular-nums"], minWidth: 44 }}
            className="text-center font-display text-title text-text"
          >
            {amount}
          </Text>
          <RoundButton look="plain" icon="plus" accessibilityLabel={`Increase ${asked} ${name}`} onPress={() => step("up")} />
        </View>
      </View>
      {!brief && record && (guided === null || height >= TALL_ENOUGH) && (
        <Text testID="set-personal-record" accessibilityLiveRegion="polite" className="px-1 font-strong text-caption text-accent">
          {`Personal Record. ${recordText(record, loadType, unit)}`}
        </Text>
      )}
      {!brief && log.setType !== "warm-up" && log.measure === "reps" && (
        <View className="gap-1">
          <Text className="pl-1 font-body text-caption text-text-muted">How many more reps could you have done?</Text>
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
