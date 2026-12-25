import { useEffect, useRef } from "react";

/** A press this soon after the screen changed under the thumb was meant for what was there before. */
const SETTLES_MS = 500;

/**
 * Does what a button does only once what is on show has been there for a moment: the set and the rest take each other's place, with
 * their buttons in the same spot, and the rest does so on its own.
 */
export function useSettled(shown: unknown) {
  const before = useRef(shown);
  const changedAt = useRef(-Infinity);
  useEffect(() => {
    if (before.current === shown) return;
    before.current = shown;
    changedAt.current = performance.now();
  }, [shown]);
  return (action: () => void) => {
    if (performance.now() - changedAt.current >= SETTLES_MS) action();
  };
}
