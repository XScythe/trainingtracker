import { Link, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { Action } from "../src/components/Action";
import { useAppData } from "../src/components/AppDataProvider";
import { cancelRestEnd } from "../src/notifications/rest-notification";

/** @public Consumed by expo-router. */
export default function HomeScreen() {
  const api = useAppData();
  const router = useRouter();
  const [next, setNext] = useState(() => api.getNextUp());
  const [unfinished, setUnfinished] = useState(() => api.getUnfinishedSession());
  // Discarding deletes the Session and its Set Logs for good, so it asks first.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const refresh = useCallback(() => {
    setNext(api.getNextUp());
    setUnfinished(api.getUnfinishedSession());
    setConfirmingDiscard(false);
  }, [api]);
  useFocusEffect(refresh);
  const nextTemplate = next?.workoutTemplate ?? null;
  const setLogCount = unfinished?.exercises.reduce((n, e) => n + e.setLogs.length, 0) ?? 0;

  return (
    <View className="flex-1 items-center justify-center bg-white p-6">
      {unfinished && (
        <View className="mb-8 items-center rounded-lg border border-amber-500 p-4">
          <Text className="text-lg font-bold">Unfinished Session</Text>
          <Text className="mt-1 text-gray-600">{unfinished.title}</Text>
          {confirmingDiscard ? (
            <>
              <Text className="mt-2 text-red-700">
                {`Discard ${unfinished.title} and its ${setLogCount} ${setLogCount === 1 ? "Set Log" : "Set Logs"}? This cannot be undone.`}
              </Text>
              <View className="mt-2 flex-row">
                <Action
                  label="Discard Session"
                  name={unfinished.title}
                  onPress={() => {
                    api.discardSession(unfinished.id);
                    void cancelRestEnd();
                    refresh();
                  }}
                />
                <Action label="Keep" name={unfinished.title} onPress={() => setConfirmingDiscard(false)} />
              </View>
            </>
          ) : (
            <View className="mt-2 flex-row">
              <Action
                label="Resume"
                name={unfinished.title}
                onPress={() => router.push({ pathname: "/sessions/[id]", params: { id: unfinished.id } })}
              />
              <Action label="Discard" name={unfinished.title} onPress={() => setConfirmingDiscard(true)} />
            </View>
          )}
        </View>
      )}
      <Text className="text-2xl font-bold">Next Up</Text>
      {next === null && <Text className="mt-2 text-gray-600">No Next Up yet. Create a Program to get started.</Text>}
      {next && next.workoutTemplate === null && <Text className="mt-2 text-gray-600">Add a Workout Template to {next.program.name}.</Text>}
      {next?.workoutTemplate && (
        <>
          <Text testID="next-up" className="mt-2 text-xl">
            {next.workoutTemplate.name}
          </Text>
          <Text className="mt-1 text-gray-600">{`${next.program.name} · ${next.program.goalProfile}`}</Text>
        </>
      )}
      {!unfinished && (
        <View className="mt-4 flex-row">
          {nextTemplate && (
            <Action
              label="Start"
              name={nextTemplate.name}
              onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: nextTemplate.id } })}
            />
          )}
          <Action label="Start freestyle" onPress={() => router.push("/sessions/start")} />
        </View>
      )}
      <Link href="/history" className="mt-6 text-lg text-blue-700">
        History
      </Link>
      <Link href="/programs" className="mt-4 text-lg text-blue-700">
        Programs
      </Link>
      <Link href="/exercises" className="mt-4 text-lg text-blue-700">
        Exercises
      </Link>
      <Link href="/gym-profiles" className="mt-4 text-lg text-blue-700">
        Gym Profiles
      </Link>
      <Link href="/settings" className="mt-4 text-lg text-blue-700">
        Settings
      </Link>
    </View>
  );
}
