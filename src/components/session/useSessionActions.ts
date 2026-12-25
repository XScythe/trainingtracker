import { useRouter } from "expo-router";
import { useAppData } from "../AppDataProvider";
import { sessionStoreOf } from "./sessionStore";

/** What a live Session's screens lead to: its end, and the screens that change its plan. */
export function useSessionActions(sessionId: string) {
  const api = useAppData();
  const router = useRouter();
  const params = { id: sessionId };
  return {
    finish: () => {
      api.finishSession(sessionId);
      sessionStoreOf(api).closed();
      router.replace({ pathname: "/sessions/[id]/report", params });
    },
    addExercise: () => router.push({ pathname: "/sessions/[id]/add-exercise", params }),
    addCardio: () => router.push({ pathname: "/sessions/[id]/add-cardio", params }),
    swap: (id: string) => router.push({ pathname: "/sessions/[id]/swap", params: { ...params, sessionExerciseId: id } }),
  };
}
