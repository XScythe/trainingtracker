import type { AppDataApi } from "../data/api";

/** Who shows what is planned and what was done, by the data it is read from. */
const listeners = new WeakMap<AppDataApi, Set<() => void>>();

/** Hears that something Train shows was changed from outside it. */
export function onTrainChanged(api: AppDataApi, listener: () => void): () => void {
  const heard = listeners.get(api) ?? new Set();
  listeners.set(api, heard.add(listener));
  return () => {
    heard.delete(listener);
  };
}

/**
 * Has Train read again at once, though it is out of sight. Left to when it is back in view, its rows would move while the screen over it
 * is still sliding away.
 */
export function trainChanged(api: AppDataApi): void {
  for (const listener of listeners.get(api) ?? []) listener();
}
