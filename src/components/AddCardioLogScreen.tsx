import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { cardioLogProblems, INTENSITIES, type Intensity } from "../domain/cardio-log";
import { displayToKm, distanceUnitFor } from "../domain/units";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { Choice } from "./Choice";

/** How many matching cardio Exercises are listed at once; searching narrows them. */
const MAX_LISTED = 12;

const INTENSITY_LABEL: Record<Intensity, string> = { easy: "Easy", moderate: "Moderate", vigorous: "Vigorous" };

function Field({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <View className="mr-4 mt-2 w-36">
      <Text className="text-sm text-gray-600">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        className="border-b border-gray-300 py-1 text-base"
      />
    </View>
  );
}

/**
 * Adds a Cardio Log to a Session, a Workout Template's or freestyle: a cardio Exercise, a duration in minutes,
 * an optional distance in the user's unit (stored in km) and an intensity.
 */
export function AddCardioLogScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const distanceUnit = distanceUnitFor(unit);
  const [search, setSearch] = useState("");
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState("");
  const [distance, setDistance] = useState("");
  const [intensity, setIntensity] = useState<Intensity>("moderate");

  const cardio = api.listExercises({ search }).filter((e) => e.movementPattern === "cardio");
  const listed = cardio.slice(0, MAX_LISTED);
  const entry = {
    durationSeconds: minutes.trim() === "" ? Number.NaN : Math.round(Number(minutes) * 60),
    distanceKm: distance.trim() === "" ? null : displayToKm(Number(distance), unit),
    intensity,
  };
  const problems = cardioLogProblems(entry);
  const shownProblems = minutes.trim() === "" ? problems.filter((p) => !p.startsWith("duration")) : problems;

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <View className="flex-row items-center justify-between">
        <Text className="text-lg font-bold">Add cardio</Text>
        <Action label="Cancel" onPress={() => router.back()} />
      </View>
      <TextInput
        accessibilityLabel="Search cardio exercises"
        placeholder="Search cardio exercises"
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
        className="mt-2 rounded-lg border border-gray-400 px-3 py-2"
      />
      <View className="mt-2 flex-row flex-wrap">
        {listed.map((e) => (
          <Choice key={e.id} label={e.name} checked={exerciseId === e.id} onPress={() => setExerciseId(e.id)} />
        ))}
      </View>
      {listed.length === 0 && <Text className="py-2 text-gray-600">No cardio exercises match.</Text>}
      {cardio.length > listed.length && <Text className="text-sm text-gray-600">Search to narrow {cardio.length} cardio exercises.</Text>}
      <View className="flex-row flex-wrap">
        <Field label="Duration (min)" value={minutes} onChange={setMinutes} />
        <Field label={`Distance (${distanceUnit})`} value={distance} onChange={setDistance} />
      </View>
      <View className="mt-2 flex-row flex-wrap">
        {INTENSITIES.map((i) => (
          <Choice key={i} label={INTENSITY_LABEL[i]} checked={intensity === i} onPress={() => setIntensity(i)} />
        ))}
      </View>
      {shownProblems.map((problem) => (
        <Text key={problem} className="mt-1 text-red-700">
          {problem.replace(/ km$/, ` ${distanceUnit}`)}
        </Text>
      ))}
      <Action
        label="Add Cardio Log"
        disabled={exerciseId === null || problems.length > 0}
        onPress={() => {
          api.addCardioLog(sessionId, { ...entry, exerciseId: exerciseId! });
          router.back();
        }}
      />
    </ScrollView>
  );
}
