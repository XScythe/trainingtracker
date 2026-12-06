import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import type { Exercise } from "../data/api";
import type { PreviousPerformance, PreviousSet, SessionExercise, SetLog, SetLogEntry } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import type { GymProfile } from "../domain/gym-profile";
import { isHardSet } from "../domain/progression";
import { SET_TYPES, setLogProblems, type SetType } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import { restAppliesAfter, slotBlocks } from "../domain/superset";
import { displayToKg, formatWeight, type WeightUnit } from "../domain/units";
import { helperTarget } from "../domain/helper-target";
import { platesApply } from "../domain/plates";
import { warmUpSets } from "../domain/warm-up";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { Choice } from "./Choice";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "./SessionHelpers";
import { LOAD_SIGN, MEASURE_LABEL, prescriptionSummary } from "./SetPrescriptionForm";

/** What a set's load field is called for the Exercise's Load Type; distance Exercises have none. */
const LOAD_LABEL: Partial<Record<LoadType, string>> = { external: "Load", bodyweight: "Added load", assisted: "Assistance", time: "Load" };
const AMOUNT_LABEL: Record<Measure, string> = { reps: "Reps", seconds: "Seconds", km: "km" };
const SET_TYPE_LABEL: Record<SetType, string> = { "warm-up": "Warm-up", working: "Working", drop: "Drop", failure: "Failure" };
const RIRS = [0, 1, 2, 3, 4, 5];

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

/** One recorded set as the user reads it, e.g. "62.5 kg × 8 reps · failure · RIR 0". */
function setLogText(log: SetLog, loadType: LoadType, unit: WeightUnit): string {
  const load = log.loadKg === null ? "" : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(log.loadKg, unit)} ${unit} × `;
  const parts = [`${load}${log.amount} ${MEASURE_LABEL[log.measure]}`, log.setType];
  if (log.rir !== null) parts.push(`RIR ${log.rir}`);
  return parts.join(" · ");
}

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

/** A number field; its accessible name adds the Exercise, e.g. "Reps Bench Press", since every Exercise has one. */
function Field({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (text: string) => void }) {
  return (
    <View className="mr-4 mt-2 w-28">
      <Text className="text-sm text-gray-600">{label}</Text>
      <TextInput
        accessibilityLabel={`${label} ${name}`}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        className="border-b border-gray-300 py-1 text-base"
      />
    </View>
  );
}

/**
 * One Exercise of the Session: its Set Prescription, the Set Logs recorded so far, and the entry for
 * the next set, which is pre-filled from the Progression Suggestion and goes back to it after each set is recorded, so each
 * Working set is one tap; without a suggestion it keeps its load and amount so a repeat set is one tap. Its RIR is kept, and its
 * Set Type goes back to Working, so a warm-up, drop or failure set is chosen for each set it applies to.
 * Its helpers open in place: the Exercise's demo sheet, the plate calculator for an Exercise loaded on a bar the
 * Gym Profile has, and suggested warm-ups for an external-weight Exercise before its first set.
 */
function SessionExerciseCard({
  exercise,
  details,
  profile,
  unit,
  showRest,
  onRecord,
}: {
  exercise: SessionExercise;
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  /** The active Gym Profile; null when none is active. */
  profile: GymProfile | null;
  unit: WeightUnit;
  showRest: boolean;
  onRecord: (entry: SetLogEntry) => void;
}) {
  const name = nameOf(exercise);
  const api = useAppData();
  // Derived from history when the Exercise appears, never stored; the previous Sessions cannot change mid-Session.
  const [previous] = useState<PreviousPerformance | null>(() => api.getPreviousPerformance(exercise.id));
  const [suggestion] = useState(() => api.getProgressionSuggestion(exercise.id));
  const suggestedLoad = suggestion?.loadKg == null ? "" : formatWeight(suggestion.loadKg, unit);
  const [load, setLoad] = useState(suggestedLoad);
  const [amount, setAmount] = useState(suggestion ? String(suggestion.amount) : "");
  const [setType, setSetType] = useState<SetType>("working");
  const [rir, setRir] = useState<number | null>(null);
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const loadLabel = LOAD_LABEL[exercise.loadType];
  // An untouched pre-filled load records the kg it was suggested in, not its rounded display.
  const loadKg =
    !loadLabel || load.trim() === "" ? null : load === suggestedLoad && suggestion ? suggestion.loadKg : displayToKg(Number(load), unit);
  const entry: SetLogEntry = { setType, amount: amount.trim() === "" ? Number.NaN : Number(amount), loadKg, rir };
  const problems = setLogProblems({ ...entry, measure: exercise.measure }, exercise.loadType);
  // Each set lines up with the previous Session's Hard Set at the same position among Hard Sets.
  const previousHardSets = previous?.sets ?? [];
  const hardIndex = (i: number) => exercise.setLogs.slice(0, i).filter(isHardSet).length;
  const hardSetsDone = exercise.setLogs.filter(isHardSet).length;
  // Plates need a bar the Gym Profile has; warm-ups an external-weight Exercise, offered while the Session has no sets for it.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && exercise.loadType === "external" && exercise.setLogs.length === 0;
  const toggleHelper = (h: "plates" | "warm-up") => setHelper(helper === h ? null : h);
  // The load being entered is what the helpers work toward; while the field is blank, the Set Prescription's target load.
  const target = helperTarget(load, unit, exercise.prescription?.loadKg ?? null);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps = helper === "warm-up" && profile && details && target.kind === "load" ? warmUpSets(profile, details, target.kg) : [];

  return (
    <View className="border-b border-gray-200 py-3">
      <Text testID="session-exercise-name" className="text-base font-bold">
        {name}
      </Text>
      {exercise.prescription && (
        <Text className="text-sm text-gray-600">
          {prescriptionSummary({ ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType }, unit, showRest)}
        </Text>
      )}
      {exercise.setLogs.map((log, i) => (
        <View key={log.id} className="flex-row flex-wrap items-baseline">
          <Text testID="set-log" className="mr-3 text-base">
            {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
          </Text>
          {previous && isHardSet(log) && (
            <Text testID="previous-set" className="text-sm text-gray-600">
              {previousSetText(previousHardSets[hardIndex(i)], unit)}
            </Text>
          )}
        </View>
      ))}
      {previous && (
        <Text testID="previous-set" className="mt-1 text-sm text-gray-600">
          {previousSetText(previousHardSets[hardSetsDone], unit)}
        </Text>
      )}
      <View className="flex-row flex-wrap">
        {details && <Action label="Demo" name={name} onPress={() => setDemoOpen(true)} />}
        {hasPlates && <Action label="Plates" name={name} onPress={() => toggleHelper("plates")} />}
        {canWarmUp && <Action label="Warm-up" name={name} onPress={() => toggleHelper("warm-up")} />}
      </View>
      {profile && hasPlates && helper === "plates" && <PlateCalculatorPanel target={target} profile={profile} unit={unit} />}
      {canWarmUp && helper === "warm-up" && (
        <WarmUpPanel
          target={target}
          sets={warmUps}
          unit={unit}
          name={name}
          onInsert={() => {
            for (const { loadKg: warmUpKg, reps } of warmUps) onRecord({ setType: "warm-up", amount: reps, loadKg: warmUpKg, rir: null });
            setHelper(null);
          }}
        />
      )}
      {details && <DemoSheet exercise={details} visible={demoOpen} onClose={() => setDemoOpen(false)} />}
      <View className="flex-row flex-wrap">
        {loadLabel && <Field label={`${loadLabel} (${unit})`} name={name} value={load} onChange={setLoad} />}
        <Field label={AMOUNT_LABEL[exercise.measure]} name={name} value={amount} onChange={setAmount} />
      </View>
      <View className="mt-2 flex-row flex-wrap">
        {SET_TYPES.map((t) => (
          <Choice key={t} label={SET_TYPE_LABEL[t]} name={name} checked={setType === t} onPress={() => setSetType(t)} />
        ))}
      </View>
      <View className="flex-row flex-wrap">
        <Choice label="No RIR" name={name} checked={rir === null} onPress={() => setRir(null)} />
        {RIRS.map((r) => (
          <Choice key={r} label={`RIR ${r}`} name={name} checked={rir === r} onPress={() => setRir(r)} />
        ))}
      </View>
      {amount.trim() !== "" &&
        problems.map((problem) => (
          <Text key={problem} className="mt-1 text-red-700">
            {problem}
          </Text>
        ))}
      <Action
        label="Record set"
        name={name}
        disabled={problems.length > 0}
        onPress={() => {
          onRecord(entry);
          setSetType("working");
          // The next set starts from the suggestion again, whatever this one was changed to (a warm-up's lighter load, a drop set's).
          if (suggestion) {
            setLoad(suggestedLoad);
            setAmount(String(suggestion.amount));
          }
        }}
      />
    </View>
  );
}

/**
 * The live Session: its Exercises in order, Supersets grouped, each with its Set Logs and the entry for
 * the next set. Every Set Log is saved the moment it is recorded; finishing stamps the end time.
 */
export function SessionScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  const refresh = () => setSession(api.getSession(sessionId)!);
  // The Exercise picker is its own screen; coming back from it shows the Exercise it added.
  useFocusEffect(useCallback(() => setSession(api.getSession(sessionId)!), [api, sessionId]));

  const profile = api.getActiveGymProfile();
  const card = (exercise: SessionExercise) => (
    <SessionExerciseCard
      key={exercise.id}
      exercise={exercise}
      details={api.getExercise(exercise.exerciseId)}
      profile={profile}
      unit={unit}
      showRest={restAppliesAfter(session.exercises, exercise.id)}
      onRecord={(entry) => {
        api.recordSetLog(exercise.id, entry);
        refresh();
      }}
    />
  );

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <Text className="text-lg font-bold">{session.title}</Text>
      {session.exercises.length === 0 && <Text className="py-3 text-gray-600">No Exercises yet.</Text>}
      {slotBlocks(session.exercises).map((block) =>
        block.kind === "slot" ? (
          card(block.slot)
        ) : (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${block.slots.map(nameOf).join(" + ")}`}
            className="my-2 border-l-4 border-blue-700 pl-3"
          >
            <Text className="pt-2 text-sm font-bold text-blue-700">Superset</Text>
            {block.slots.map(card)}
          </View>
        ),
      )}
      {session.endedAt === null && (
        <View className="flex-row py-4">
          <Action
            label="Add Exercise"
            onPress={() => router.push({ pathname: "/sessions/[id]/add-exercise", params: { id: sessionId } })}
          />
          <Action
            label="Finish Session"
            onPress={() => {
              api.finishSession(sessionId);
              router.dismissTo("/");
            }}
          />
        </View>
      )}
    </ScrollView>
  );
}
