import { useCallback, useState } from "react";
import type { Session, SessionExercise } from "../../data/sessions";
import type { LiveSession } from "./liveSessionModule";

/**
 * Removing an Exercise from the live Session: at once where nothing is logged on it, else once that is confirmed. `asked` is the
 * Exercise to confirm, whatever is on show meanwhile; null with no question up. `ask` is the same for as long as `live` is.
 */
export function useRemoveExercise(live: LiveSession, session: Session) {
  const [askedId, setAskedId] = useState<string | null>(null);
  const remove = useCallback((exercise: SessionExercise) => live.remove(exercise), [live]);
  return {
    asked: session.exercises.find((e) => e.id === askedId) ?? null,
    ask: useCallback((exercise: SessionExercise) => (exercise.setLogs.length > 0 ? setAskedId(exercise.id) : remove(exercise)), [remove]),
    confirm: remove,
    close: () => setAskedId(null),
  };
}
