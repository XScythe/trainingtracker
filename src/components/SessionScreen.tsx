import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import type { Exercise } from "../data/api";
import type { CardioLog, SessionExercise, SetLog, SetLogEntry } from "../data/sessions";
import { formatDuration } from "../domain/cardio-log";
import type { LoadType } from "../domain/exercise-enrichment";
import type { GymProfile } from "../domain/gym-profile";
import { SET_TYPES, SIDES, setLogProblems, type SetType, type Side } from "../domain/set-log";
import type { Measure } from "../domain/set-prescription";
import { moveBlock, moveWithinSuperset, restAppliesAfter, slotBlocks } from "../domain/superset";
import { displayToKg, displayToKm, distanceUnitFor, formatDistance, formatWeight, type WeightUnit } from "../domain/units";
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
const amountLabel = (measure: Measure, unit: WeightUnit) =>
  measure === "km" ? `Distance (${distanceUnitFor(unit)})` : measure === "seconds" ? "Seconds" : "Reps";
const SIDE_LABEL: Record<Side, string> = { left: "Left", right: "Right" };
const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left" };
const SET_TYPE_LABEL: Record<SetType, string> = { "warm-up": "Warm-up", working: "Working", drop: "Drop", failure: "Failure" };
const RIRS = [0, 1, 2, 3, 4, 5];

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

/** One recorded set as the user reads it, e.g. "62.5 kg × 8 reps · left · failure · RIR 0". */
function setLogText(log: SetLog, loadType: LoadType, unit: WeightUnit): string {
  const load = log.loadKg === null ? "" : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(log.loadKg, unit)} ${unit} × `;
  const amount = log.measure === "km" ? formatDistance(log.amount, unit) : `${log.amount} ${MEASURE_LABEL[log.measure]}`;
  const parts = [`${load}${amount}`];
  if (log.side !== null) parts.push(log.side);
  parts.push(log.setType);
  if (log.rir !== null) parts.push(`RIR ${log.rir}`);
  return parts.join(" · ");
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

/** The fields of the next set of one Session Exercise, as typed. */
interface SetDraft {
  load: string;
  amount: string;
  setType: SetType;
  rir: number | null;
  side: Side | null;
}

const EMPTY_DRAFT: SetDraft = {
  load: "",
  amount: "",
  setType: "working",
  rir: null,
  side: null,
};

/**
 * One Exercise of the Session: its Set Prescription, the Set Logs recorded so far, and the entry for
 * the next set, which keeps its load, amount and RIR after recording so a repeat set is one tap. Its
 * Set Type goes back to Working, so a warm-up, drop or failure set is chosen for each set it applies to.
 * The entry is the Session's, kept by Session Exercise, so skipping or moving another Exercise, which
 * can take this one out of a Superset or into a different place in the screen, never clears it.
 * Its helpers open in place: the Exercise's demo sheet, the plate calculator for an Exercise loaded on a bar the
 * Gym Profile has, and suggested warm-ups for an external-weight Exercise before its first set; a unilateral
 * Exercise's are done on each side, so each step is inserted as a left and a right Set Log.
 */
function SessionExerciseCard({
  exercise,
  details,
  profile,
  unit,
  showRest,
  draft,
  onDraft,
  onRecord,
  changes,
}: {
  exercise: SessionExercise;
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  /** The active Gym Profile; null when none is active. */
  profile: GymProfile | null;
  unit: WeightUnit;
  showRest: boolean;
  draft: SetDraft;
  onDraft: (changes: Partial<SetDraft>) => void;
  onRecord: (entry: SetLogEntry) => void;
  /** Swap, skip and move, for an unfinished Session; null when the plan can no longer change. */
  changes: {
    onSwap: () => void;
    onSkip: () => void;
    /** Where the Exercise goes by one place up or down, as the new order of the active Exercises; null at the ends. */
    moveTo: (by: -1 | 1) => string[] | null;
    onMove: (orderedIds: string[]) => void;
  } | null;
}) {
  const name = nameOf(exercise);
  const { load, amount, setType, rir, side } = draft;
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const loadLabel = LOAD_LABEL[exercise.loadType];
  const loadKg = !loadLabel || load.trim() === "" ? null : displayToKg(Number(load), unit);
  const typed = amount.trim() === "" ? Number.NaN : Number(amount);
  // Distances are typed in the user's unit and kept in km.
  const entry: SetLogEntry = {
    setType,
    amount: exercise.measure === "km" ? displayToKm(typed, unit) : typed,
    loadKg,
    rir,
    side: exercise.unilateral ? side : null,
  };
  const problems = setLogProblems(
    { ...entry, side: entry.side ?? null, measure: exercise.measure },
    exercise.loadType,
    exercise.unilateral,
    distanceUnitFor(unit),
  );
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
          {prescriptionSummary(
            { ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType },
            unit,
            showRest,
            unit,
          )}
        </Text>
      )}
      {exercise.setLogs.map((log, i) => (
        <Text key={log.id} testID="set-log" className="text-base">
          {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
        </Text>
      ))}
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
            for (const { loadKg: warmUpKg, reps } of warmUps) {
              for (const warmUpSide of exercise.unilateral ? SIDES : [null]) {
                onRecord({ setType: "warm-up", amount: reps, loadKg: warmUpKg, rir: null, side: warmUpSide });
              }
            }
            setHelper(null);
          }}
        />
      )}
      {details && <DemoSheet exercise={details} visible={demoOpen} onClose={() => setDemoOpen(false)} />}
      <View className="flex-row flex-wrap">
        {loadLabel && <Field label={`${loadLabel} (${unit})`} name={name} value={load} onChange={(text) => onDraft({ load: text })} />}
        <Field label={amountLabel(exercise.measure, unit)} name={name} value={amount} onChange={(text) => onDraft({ amount: text })} />
      </View>
      <View className="mt-2 flex-row flex-wrap">
        {SET_TYPES.map((t) => (
          <Choice key={t} label={SET_TYPE_LABEL[t]} name={name} checked={setType === t} onPress={() => onDraft({ setType: t })} />
        ))}
      </View>
      {exercise.unilateral && (
        <View className="flex-row flex-wrap">
          {SIDES.map((x) => (
            <Choice key={x} label={SIDE_LABEL[x]} name={name} checked={side === x} onPress={() => onDraft({ side: x })} />
          ))}
        </View>
      )}
      <View className="flex-row flex-wrap">
        <Choice label="No RIR" name={name} checked={rir === null} onPress={() => onDraft({ rir: null })} />
        {RIRS.map((r) => (
          <Choice key={r} label={`RIR ${r}`} name={name} checked={rir === r} onPress={() => onDraft({ rir: r })} />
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
          // A unilateral Exercise's next set is the other side's.
          onDraft({ setType: "working", ...(side !== null && { side: OTHER_SIDE[side] }) });
        }}
      />
      {changes && (
        <View className="flex-row flex-wrap">
          <Action label="Swap" name={name} onPress={changes.onSwap} />
          <Action label="Skip" name={name} onPress={changes.onSkip} />
          <Action label="Move up" name={name} disabled={changes.moveTo(-1) === null} onPress={() => changes.onMove(changes.moveTo(-1)!)} />
          <Action label="Move down" name={name} disabled={changes.moveTo(1) === null} onPress={() => changes.onMove(changes.moveTo(1)!)} />
        </View>
      )}
    </View>
  );
}

const NOT_PERFORMED_LABEL = { skipped: "Skipped", swapped: "Swapped out" } as const;

/** An Exercise skipped or swapped away: kept in the Session with the sets already recorded on it. */
function NotPerformedExercise({ exercise, unit }: { exercise: SessionExercise; unit: WeightUnit }) {
  return (
    <View className="border-b border-gray-200 py-2">
      <Text className="text-sm text-gray-600">{NOT_PERFORMED_LABEL[exercise.status as keyof typeof NOT_PERFORMED_LABEL]}</Text>
      <Text testID="not-performed-name" className="text-base">
        {nameOf(exercise)}
      </Text>
      {exercise.setLogs.map((log, i) => (
        <Text key={log.id} testID="not-performed-set-log" className="text-base">
          {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
        </Text>
      ))}
    </View>
  );
}

/** One Cardio Log as the user reads it, e.g. "Treadmill · 25 min · 4.2 km · vigorous"; the distance is left out when none was recorded. */
function cardioLogText(log: CardioLog, unit: WeightUnit): string {
  const parts = [log.exerciseName ?? log.exerciseId, formatDuration(log.durationSeconds)];
  if (log.distanceKm !== null) parts.push(formatDistance(log.distanceKm, unit));
  parts.push(log.intensity);
  return parts.join(" · ");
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
  // Each Exercise's next-set entry, by Session Exercise, so it outlives the card being drawn somewhere else.
  const [drafts, setDrafts] = useState<Record<string, SetDraft>>({});
  // The Exercise picker is its own screen; coming back from it shows the Exercise it added.
  useFocusEffect(useCallback(() => setSession(api.getSession(sessionId)!), [api, sessionId]));

  const profile = api.getActiveGymProfile();
  const unfinished = session.endedAt === null;
  // Skipped and swapped-out Exercises are shown apart, so Supersets and rest follow the Exercises still to do.
  const active = session.exercises.filter((e) => e.status === "active");
  const notPerformed = session.exercises.filter((e) => e.status !== "active");
  const reorder = (orderedIds: string[]) => {
    api.reorderSessionExercises(sessionId, orderedIds);
    refresh();
  };

  const card = (exercise: SessionExercise) => {
    // In a Superset, Move up and Move down reorder within it; a single Exercise moves past whole blocks.
    const inSuperset = slotBlocks(active).some((b) => b.kind === "superset" && b.slots.some((e) => e.id === exercise.id));
    return (
      <SessionExerciseCard
        key={exercise.id}
        exercise={exercise}
        details={api.getExercise(exercise.exerciseId)}
        profile={profile}
        unit={unit}
        showRest={restAppliesAfter(active, exercise.id)}
        draft={drafts[exercise.id] ?? EMPTY_DRAFT}
        onDraft={(changes) =>
          setDrafts((all) => ({
            ...all,
            [exercise.id]: { ...(all[exercise.id] ?? EMPTY_DRAFT), ...changes },
          }))
        }
        onRecord={(entry) => {
          api.recordSetLog(exercise.id, entry);
          refresh();
        }}
        changes={
          unfinished
            ? {
                onSwap: () => router.push({ pathname: "/sessions/[id]/swap", params: { id: sessionId, sessionExerciseId: exercise.id } }),
                onSkip: () => {
                  api.skipSessionExercise(exercise.id);
                  refresh();
                },
                moveTo: (by) => (inSuperset ? moveWithinSuperset(active, exercise.id, by) : moveBlock(active, exercise.id, by)),
                onMove: reorder,
              }
            : null
        }
      />
    );
  };

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <Text className="text-lg font-bold">{session.title}</Text>
      {active.length === 0 && notPerformed.length === 0 && <Text className="py-3 text-gray-600">No Exercises yet.</Text>}
      {slotBlocks(active).map((block) =>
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
            {unfinished && (
              <View className="flex-row flex-wrap">
                <Action
                  label="Move Superset up"
                  name={block.slots.map(nameOf).join(" + ")}
                  disabled={moveBlock(active, block.slots[0].id, -1) === null}
                  onPress={() => reorder(moveBlock(active, block.slots[0].id, -1)!)}
                />
                <Action
                  label="Move Superset down"
                  name={block.slots.map(nameOf).join(" + ")}
                  disabled={moveBlock(active, block.slots[0].id, 1) === null}
                  onPress={() => reorder(moveBlock(active, block.slots[0].id, 1)!)}
                />
              </View>
            )}
          </View>
        ),
      )}
      {notPerformed.map((e) => (
        <NotPerformedExercise key={e.id} exercise={e} unit={unit} />
      ))}
      {session.cardioLogs.map((log) => (
        <Text key={log.id} testID="cardio-log" className="border-b border-gray-200 py-3 text-base">
          {cardioLogText(log, unit)}
        </Text>
      ))}
      {unfinished && (
        <View className="flex-row flex-wrap py-4">
          <Action
            label="Add Exercise"
            onPress={() => router.push({ pathname: "/sessions/[id]/add-exercise", params: { id: sessionId } })}
          />
          <Action label="Add cardio" onPress={() => router.push({ pathname: "/sessions/[id]/add-cardio", params: { id: sessionId } })} />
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
