import { useRouter } from "expo-router";
import { useAppData } from "./AppDataProvider";
import { liveSessionHref } from "./liveSession";

/**
 * Starts a Session from a Workout Template, or freestyle for null, and opens it. Only where there is something to settle first, one of
 * several Gym Profiles or a Session left unfinished, does it open the page that asks.
 */
export function useStartSession() {
  const api = useAppData();
  const router = useRouter();
  return (workoutTemplateId: string | null) => {
    if (api.getUnfinishedSession() || api.listGymProfiles().length > 1)
      router.push({ pathname: "/sessions/start", params: workoutTemplateId === null ? {} : { workoutTemplateId } });
    else router.push(liveSessionHref(api.startSession({ workoutTemplateId }).id));
  };
}
