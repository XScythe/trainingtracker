import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { SessionExercise, SetLogEntry } from "../data/sessions";
import { restAppliesAfter, slotBlocks } from "../domain/superset";
import type { WeightUnit } from "../domain/units";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { SetLogForm, setLogText } from "./SetLogForm";
import { prescriptionSummary } from "./SetPrescriptionForm";

const nameOf = (e: SessionExercise) => e.exerciseName ?? e.exerciseId;

/**
 * One Exercise of the Session: its Set Prescription, the Set Logs recorded so far, and the entry for
 * the next set, which keeps its load, amount and RIR after recording so a repeat set is one tap. Its
 * Set Type goes back to Working, so a warm-up, drop or failure set is chosen for each set it applies to.
 */
function SessionExerciseCard({
  exercise,
  unit,
  showRest,
  onRecord,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  showRest: boolean;
  onRecord: (entry: SetLogEntry) => void;
}) {
  const name = nameOf(exercise);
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
        <Text key={log.id} testID="set-log" className="text-base">
          {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
        </Text>
      ))}
      <SetLogForm
        name={name}
        loadType={exercise.loadType}
        measure={exercise.measure}
        unit={unit}
        submitLabel="Record set"
        onSubmit={onRecord}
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

  const card = (exercise: SessionExercise) => (
    <SessionExerciseCard
      key={exercise.id}
      exercise={exercise}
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
              router.replace({ pathname: "/sessions/[id]/report", params: { id: sessionId } });
            }}
          />
        </View>
      )}
    </ScrollView>
  );
}
