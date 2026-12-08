import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { cardioLogProblems, INTENSITIES, type Intensity } from "../domain/cardio-log";
import { displayToKm, distanceUnitFor } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { TextField } from "./ui/TextField";

/** How many matching cardio Exercises are listed at once; searching narrows them. */
const MAX_LISTED = 12;

const INTENSITY_LABEL: Record<Intensity, string> = { easy: "Easy", moderate: "Moderate", vigorous: "Vigorous" };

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
    <Screen
      footer={
        <Button
          variant="primary"
          size="large"
          label="Add Cardio Log"
          disabled={exerciseId === null || problems.length > 0}
          onPress={() => {
            api.addCardioLog(sessionId, { ...entry, exerciseId: exerciseId! });
            router.back();
          }}
        />
      }
    >
      <SectionHeader variant="title" title="Add cardio" action={<Button label="Cancel" onPress={() => router.back()} />} />
      <TextField label="Search cardio exercises" value={search} onChangeText={setSearch} autoCorrect={false} />
      <View className="flex-row flex-wrap gap-2">
        {listed.map((e) => (
          <Chip key={e.id} label={e.name} selected={exerciseId === e.id} onPress={() => setExerciseId(e.id)} />
        ))}
      </View>
      {listed.length === 0 && <EmptyState title="No cardio exercises match." />}
      {cardio.length > listed.length && (
        <Text className="font-body text-caption text-text-muted">Search to narrow {cardio.length} cardio exercises.</Text>
      )}
      <View className="flex-row gap-2">
        <NumberDisplay size="title" label="Duration (min)" value={minutes} onChangeText={setMinutes} />
        <NumberDisplay size="title" label={`Distance (${distanceUnit})`} value={distance} onChangeText={setDistance} />
      </View>
      <View className="flex-row flex-wrap gap-2">
        {INTENSITIES.map((i) => (
          <Chip key={i} label={INTENSITY_LABEL[i]} selected={intensity === i} onPress={() => setIntensity(i)} />
        ))}
      </View>
      {shownProblems.map((problem) => (
        <Text key={problem} className="font-body text-caption text-danger">
          {problem.replace(/ km$/, ` ${distanceUnit}`)}
        </Text>
      ))}
    </Screen>
  );
}
