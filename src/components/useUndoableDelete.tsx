import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Snackbar } from "./ui/Snackbar";

/** How long Undo stays on offer. */
export const UNDO_MS = 6000;

/** What was just done, while it can still be taken back: kept until Undo's time is up, counted anew from each thing set. */
export function useWhileUndoable<T>() {
  const [done, setDone] = useState<T | null>(null);
  useEffect(() => {
    if (done === null) return undefined;
    const id = setTimeout(() => setDone(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [done]);
  return [done, setDone] as const;
}

type Pending = { id: string; message: string; commit: () => void };

/**
 * Deleting with an undo instead of a confirmation. `remove` hides the item (`hidden` is its id) and offers `snackbar`;
 * `commit` runs, deleting it for good, when Undo's time is up, when another delete starts, and when the screen is left or
 * loses focus, so nothing waits on a screen that is gone. Undo drops the delete: the item was never deleted. Closing the
 * app inside the time keeps the item. Editing what stays does not commit: the data API's edits take the hidden item's id.
 */
export function useUndoableDelete() {
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const settle = useCallback((run: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const done = current.current;
    current.current = null;
    setPending(null);
    if (run) done?.commit();
  }, []);
  const remove = (id: string, message: string, commit: () => void) => {
    settle(true);
    const next = { id, message, commit };
    current.current = next;
    setPending(next);
    timer.current = setTimeout(() => settle(true), UNDO_MS);
  };
  // Leaving the screen, by Back or by opening another over it, commits.
  useFocusEffect(useCallback(() => () => settle(true), [settle]));
  useEffect(() => () => settle(true), [settle]);

  return {
    hidden: pending?.id ?? null,
    remove,
    /** Deletes the hidden item now, for an action that has to find it gone. */
    commit: () => settle(true),
    snackbar: pending && <Snackbar message={pending.message} actionLabel="Undo" onAction={() => settle(false)} />,
  };
}
