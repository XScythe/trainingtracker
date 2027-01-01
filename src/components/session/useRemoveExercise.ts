import { useCallback, useState } from "react";
import type { Session, SessionExercise } from "../../data/sessions";
import { exerciseNameOf } from "../sessionFormat";
import type { LiveSession } from "./liveSessionModule";

/**
 * Removing an Exercise from the live Session: at once where nothing is logged on it, else once that is confirmed. `onRemoved` says
 * what was done, while it can be taken back. `asked` is the Exercise to confirm, whatever is on show meanwhile; null with no
 * question up. `ask` is the same for as long as `onRemoved` is.
 */
export function useRemoveExercise(live: LiveSession, session: Session, onRemoved: (message: string, undo: () => void) => void) {
  const [askedId, setAskedId] = useState<string | null>(null);
  const remove = useCallback(
    (exercise: SessionExercise) => onRemoved(`Removed ${exerciseNameOf(exercise)}`, live.remove(exercise)),
    [live, onRemoved],
  );
  return {
    asked: session.exercises.find((e) => e.id === askedId) ?? null,
    ask: useCallback((exercise: SessionExercise) => (exercise.setLogs.length > 0 ? setAskedId(exercise.id) : remove(exercise)), [remove]),
    confirm: remove,
    close: () => setAskedId(null),
  };
}
