import type { AppDataApi, Exercise } from "../../data/api";
import type { Session, SessionExercise } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import type { ExercisePerformance } from "../../domain/personal-records";
import type { Kg } from "../../domain/units";
import type { ExerciseDraft, ExerciseHistory } from "./setRows";

/** Each Session Exercise's table rows and what is typed into them, by its id. */
export type SessionDrafts = Readonly<Record<string, ExerciseDraft>>;

/** What is read of a Session Exercise's past: what fills and compares its sets, and the performances its records stand against. */
export interface Past extends ExerciseHistory {
  performances: ExercisePerformance[];
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
}

/** What a listener outside the screen hears: something was typed, something was saved, or the live Session is no more. */
type SessionChange = "typed" | "saved" | "closed";

/**
 * The live Session as the app holds it: what is saved, read once per change, and what is typed but not yet logged. The screen and
 * the notification both read it and both change it, so neither has to be there for the other, and what was typed is still there
 * when the screen is opened again.
 */
export interface SessionStore {
  /** The Session as saved; the same object until something is, and the same objects within it for the Exercises it left alone. */
  session: (id: string) => Session;
  /** What the Session's sets are filled, compared and measured with, as saved: the active Gym Profile and the body weight on its day. */
  profile: () => GymProfile | null;
  bodyWeightKg: (session: Session) => Kg | null;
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

/** `earlier` when it reads the same as `now`, so that what is drawn from it need not be drawn again. */
const unlessSame = <T>(earlier: T | undefined, now: T): T =>
  earlier !== undefined && JSON.stringify(earlier) === JSON.stringify(now) ? earlier : now;

function createSessionStore(api: AppDataApi): SessionStore {
  let read: Session | null = null;
  let before: Session | null = null;
  let profile: { of: GymProfile | null } | null = null;
  let weights = new Map<string, Kg | null>();
  const forget = () => {
    before = read ?? before;
    read = null;
    weights = new Map();
  };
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
      if (read?.id !== id) {
        const now = api.getSession(id)!;
        const earlier = new Map(before?.exercises.map((e) => [e.id, e]));
        read = { ...now, exercises: now.exercises.map((e) => unlessSame(earlier.get(e.id), e)) };
        // Read with it, so that what changed meanwhile elsewhere in the app counts from here on.
        const active = api.getActiveGymProfile();
        profile = { of: unlessSame(profile?.of, active) };
      }
      return read;
    },
    profile: () => (profile ??= { of: api.getActiveGymProfile() }).of,
    bodyWeightKg({ id, startedAt }) {
      if (!weights.has(id)) weights.set(id, api.getBodyWeightKg(startedAt));
      return weights.get(id)!;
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
        details: api.getExercise(exerciseId),
      };
      pasts.set(id, past);
      return past;
    },
    reread() {
      forget();
      pasts = new Map();
    },
    saved() {
      forget();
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
