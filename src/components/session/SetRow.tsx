import { Text, View } from "react-native";
import type { PreviousSet, SessionExercise, SetLogEntry } from "../../data/sessions";
import { bodyWeightLoadKg } from "../../domain/effective-load";
import type { LoadType } from "../../domain/exercise-enrichment";
import { isHardSet, type ProgressionSuggestion } from "../../domain/progression";
import { setLogProblems, type Side } from "../../domain/set-log";
import type { Measure } from "../../domain/set-prescription";
import { distanceUnitFor, formatWeight, type WeightUnit } from "../../domain/units";
import { EMPTY_DRAFT, setLogEntryOf, setLogText, suggestedAmountText, type SetDraft } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { Button } from "../ui/Button";

/** The side a unilateral Exercise's next set is done on: the other one. */
const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left" };

/**
 * A previous set as the user reads it beside the one they are doing, e.g. "Previous: 60 kg × 8 reps · RIR 2". It reads as it was
 * recorded, under the Load Type it was performed with, even when the Exercise's Load Type has been corrected since.
 */
function previousSetText(previous: PreviousSet | undefined, unit: WeightUnit): string {
  if (!previous) return "Previous: —";
  const parts = [setLogText(previous, previous.loadType, unit).split(" · ")[0]];
  if (previous.setType !== "working") parts.push(previous.setType);
  if (previous.rir !== null) parts.push(`RIR ${previous.rir}`);
  return `Previous: ${parts.join(" · ")}`;
}

/** The entry a set starts from before anything is typed: the Progression Suggestion's load and amount, else blank. */
function suggestedDraft(suggestion: { amount: number; loadKg: number | null } | null, measure: Measure, unit: WeightUnit): SetDraft {
  return {
    ...EMPTY_DRAFT,
    load: suggestion?.loadKg == null ? "" : formatWeight(suggestion.loadKg, unit),
    amount: suggestedAmountText(suggestion, measure, unit),
  };
}

/**
 * The next set of a Session Exercise: its entry as typed, or pre-filled from the Progression Suggestion; the Set Log that
 * entry stands for and why it cannot be saved yet; and the entry the set after it starts from. That one goes back to the
 * suggestion, whatever this one was changed to (a warm-up's lighter load, a drop set's), so each Working set is one tap;
 * without a suggestion it keeps its load and amount so a repeat set is one tap. Its RIR is kept, its Set Type goes back to
 * Working, so a warm-up, drop or failure set is chosen for each set it applies to, and a unilateral Exercise's is the other
 * side's.
 */
export function nextSet(
  exercise: SessionExercise,
  suggestion: ProgressionSuggestion | null,
  typed: SetDraft | undefined,
  unit: WeightUnit,
) {
  const draft = typed ?? suggestedDraft(suggestion, exercise.measure, unit);
  // An untouched pre-filled load records the kg it was suggested in, not its rounded display.
  const entry = setLogEntryOf(draft, exercise.loadType, exercise.measure, unit, suggestion?.loadKg ?? null, exercise.unilateral);
  const problems = setLogProblems(
    { ...entry, side: entry.side ?? null, measure: exercise.measure },
    exercise.loadType,
    exercise.unilateral,
    distanceUnitFor(unit),
  );
  const { load, amount } = suggestion ? suggestedDraft(suggestion, exercise.measure, unit) : draft;
  const following: SetDraft = { ...draft, load, amount, setType: "working", side: draft.side && OTHER_SIDE[draft.side] };
  return { draft, entry, problems, following };
}

/**
 * What a bodyweight or assisted set effectively moves, under the load as entered; nothing for another Load Type or without a
 * Weigh-in. Shown only: a Set Log keeps what was entered.
 */
export function EffectiveLoad({
  testID,
  loadType,
  loadKg,
  bodyWeightKg,
  unit,
}: {
  testID: "effective-load" | "entry-effective-load";
  loadType: LoadType;
  loadKg: number | null;
  bodyWeightKg: number | null;
  unit: WeightUnit;
}) {
  const effectiveKg = bodyWeightLoadKg(loadType, loadKg, bodyWeightKg);
  if (effectiveKg === null) return null;
  return (
    <Text testID={testID} className="font-body text-caption text-text-muted">
      {`Effective load: ${formatWeight(effectiveKg, unit)} ${unit}`}
    </Text>
  );
}

/** What to beat and what to aim for, beside one set: the previous performance and the Progression Suggestion. */
export function PreviousAndSuggested({
  previous,
  suggested,
  unit,
}: {
  /** Absent when the Exercise has no previous performance; its set at this position may be too. */
  previous: { set: PreviousSet | undefined } | null;
  suggested: string | null;
  unit: WeightUnit;
}) {
  return (
    <>
      {previous && (
        <Text testID="previous-set" className="font-body text-caption text-text-muted">
          {previousSetText(previous.set, unit)}
        </Text>
      )}
      {suggested && (
        <Text testID="suggested-set" className="font-body text-caption text-text-muted">
          {suggested}
        </Text>
      )}
    </>
  );
}

/** One recorded Set Log, numbered; a Hard Set with what there was to beat and aim for. */
export function SetRow({
  number,
  log,
  loadType,
  bodyWeightKg,
  previous,
  suggested,
  unit,
}: {
  number: number;
  log: SessionExercise["setLogs"][number];
  loadType: LoadType;
  bodyWeightKg: number | null;
  previous: { set: PreviousSet | undefined } | null;
  suggested: string | null;
  unit: WeightUnit;
}) {
  return (
    <View className="flex-row flex-wrap items-baseline gap-x-3">
      <Text testID="set-log" className="font-strong text-body text-text">
        {`${number}. ${setLogText(log, loadType, unit)}`}
      </Text>
      <EffectiveLoad testID="effective-load" loadType={loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
      {isHardSet(log) && <PreviousAndSuggested previous={previous} suggested={suggested} unit={unit} />}
    </View>
  );
}

/** Logs the next set of the current Exercise: the screen's one accent action, at the bottom in thumb reach. */
export function LogSet({
  exercise,
  suggestion,
  unit,
  draft,
  onDraft,
  onRecord,
}: {
  exercise: SessionExercise;
  suggestion: ProgressionSuggestion | null;
  unit: WeightUnit;
  draft?: SetDraft | undefined;
  onDraft: (changes: Partial<SetDraft>) => void;
  onRecord: (entry: SetLogEntry) => void;
}) {
  const { entry, problems, following } = nextSet(exercise, suggestion, draft, unit);
  return (
    <Button
      variant="primary"
      size="large"
      label="Record set"
      name={exerciseNameOf(exercise)}
      disabled={problems.length > 0}
      onPress={() => {
        onRecord(entry);
        onDraft(following);
      }}
    />
  );
}
