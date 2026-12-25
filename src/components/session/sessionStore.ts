import type { AppDataApi } from "../../data/api";
import type { Session, SessionExercise } from "../../data/sessions";
import type { ExercisePerformance } from "../../domain/personal-records";
import type { ExerciseDraft, ExerciseHistory } from "./setRows";

/** Each Session Exercise's table rows and what is typed into them, by its id. */
export type SessionDrafts = Readonly<Record<string, ExerciseDraft>>;

/** What is read of a Session Exercise's past: what fills and compares its sets, and the performances its records stand against. */
interface Past extends ExerciseHistory {
  performances: ExercisePerformance[];
}

/** What a listener outside the screen hears: something was typed, something was saved, or the live Session is no more. */
type SessionChange = "typed" | "saved" | "closed";

/**
 * The live Session as the app holds it: what is saved, read once per change, and what is typed but not yet logged. The screen and
 * the notification both read it and both change it, so neither has to be there for the other, and what was typed is still there
 * when the screen is opened again.
 */
export interface SessionStore {
  /** The Session as saved; the same object until something is. */
  session: (id: string) => Session;
  drafts: (id: string) => SessionDrafts;
  setDraft: (sessionId: string, exerciseId: string, draft: ExerciseDraft) => void;
  /** What history says of a Session Exercise. Derived when it is first asked for, never stored. */
  past: (exercise: SessionExercise) => Past;
  /**
   * Reads everything saved anew, telling nobody: for the screen as it opens. Past Sessions are edited from History, which the
   * screen is not beneath, so history is right for as long as it is up.
   */
  reread: () => void;
  /** Something saved of the Session changed. */
  saved: () => void;
  /** The live Session was finished, discarded or replaced: what was typed is forgotten. The screen, on its way out, stays as it is. */
  closed: () => void;
  /** Hears that the screen must be drawn again. */
  subscribe: (listener: () => void) => () => void;
  /** Hears every change, and which. */
  observe: (listener: (change: SessionChange) => void) => () => void;
}

const NONE: SessionDrafts = {};

function createSessionStore(api: AppDataApi): SessionStore {
  let read: Session | null = null;
  let typed: { sessionId: string; drafts: SessionDrafts } | null = null;
  let pasts = new Map<string, Past>();
  const screens = new Set<() => void>();
  const observers = new Set<(change: SessionChange) => void>();
  const tell = (change: SessionChange) => {
    if (change !== "closed") for (const listener of screens) listener();
    for (const listener of observers) listener(change);
  };
  const drafts = (id: string) => (typed?.sessionId === id ? typed.drafts : NONE);
  const listenIn = <T>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    session(id) {
      if (read?.id !== id) read = api.getSession(id)!;
      return read;
    },
    drafts,
    setDraft(sessionId, exerciseId, draft) {
      typed = { sessionId, drafts: { ...drafts(sessionId), [exerciseId]: draft } };
      tell("typed");
    },
    past({ id, exerciseId }) {
      const past = pasts.get(id) ?? {
        previous: api.getPreviousPerformance(id),
        suggestion: api.getProgressionSuggestion(id),
        performances: api.getExerciseHistory(exerciseId),
      };
      pasts.set(id, past);
      return past;
    },
    reread() {
      read = null;
      pasts = new Map();
    },
    saved() {
      read = null;
      tell("saved");
    },
    closed() {
      typed = null;
      pasts = new Map();
      tell("closed");
    },
    subscribe: (listener) => listenIn(screens, listener),
    observe: (listener) => listenIn(observers, listener),
  };
}

const stores = new WeakMap<AppDataApi, SessionStore>();

/** The one store over `api`. */
export function sessionStoreOf(api: AppDataApi): SessionStore {
  const store = stores.get(api) ?? createSessionStore(api);
  stores.set(api, store);
  return store;
}
