import { useRouter } from "expo-router";
import { useLiveSession } from "./liveSessionModule";

/** What a live Session's screens lead to: its end, and the screens that change its plan. */
export function useSessionActions(sessionId: string) {
  const live = useLiveSession(sessionId);
  const router = useRouter();
  const params = { id: sessionId };
  return {
    finish: () => {
      // Pressed twice, it is finished once.
      if (live.finish()) router.replace({ pathname: "/sessions/[id]/report", params });
    },
    /** With `go` the Exercise added is the one to do next, as it is in any freestyle Session. */
    addExercise: ({ go }: { go: boolean }) =>
      router.push({ pathname: "/sessions/[id]/add-exercise", params: go ? { ...params, go: "1" } : params }),
    addCardio: () => router.push({ pathname: "/sessions/[id]/add-cardio", params }),
    swap: (id: string) => router.push({ pathname: "/sessions/[id]/swap", params: { ...params, sessionExerciseId: id } }),
  };
}
