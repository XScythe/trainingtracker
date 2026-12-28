import type { RirAim } from "../../domain/set-guidance";
import type { AppDataApi, Exercise } from "../../data/api";
import type { Session, SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import type { ExercisePerformance } from "../../domain/personal-records";
import type { Rest } from "../../domain/rest-timer";
import type { Kg } from "../../domain/units";
import type { ExerciseDraft, ExerciseHistory } from "./setRows";

/** Each Session Exercise's table rows and what is typed into them, by its id. */
export type SessionDrafts = Readonly<Record<string, ExerciseDraft>>;

/** What is read of a Session Exercise's past: what fills and compares its sets, and the performances its records stand against. */
export interface Past extends ExerciseHistory {
  performances: ExercisePerformance[];
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  /** The RIR its sets are to end with; null for one added freestyle. */
  rirAim: RirAim | null;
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
  /** The Session Exercise the user picked to do next, by its id, until a set is logged; null for the order the Session has. */
  picked: () => string | null;
  pick: (exerciseId: string | null) => void;
  /** The moment the set to do was begun, where no rest's end says it: Start was pressed, or no rest followed the set before. */
  begun: () => number | null;
  begin: (at: number | null) => void;
  /** The rest ended before its time, until another set is logged, so that the user can go back to it. */
  cutShort: () => Rest | null;
  cut: (rest: Rest | null) => void;
  /** What logged sets being edited now read, by Set Log: what follows from them does so before the edit is saved. */
  held: () => ReadonlyMap<string, SetLogEntry>;
  /** Holds what a logged set now reads until its edit is completed; null while that cannot be saved. */
  hold: (setLogId: string, entry: SetLogEntry | null) => void;
  /** What is held, to be saved, and held no longer. */
  takeHeld: () => ReadonlyMap<string, SetLogEntry>;
  /** What history says of a Session Exercise. Derived when it is first asked for, never stored. */
  past: (exercise: SessionExercise) => Past;
  /**
   * Reads everything saved anew, telling nobody: for the screen as it opens. Past Sessions are edited from History, which the
   * screen is not beneath, so history is right for as long as it is up.
   */
  reread: () => void;
  /** Something saved of the Session changed. */
  saved: () => void;
  /** Something the Session's sets are filled from changed outside it: a setting, the Gym Profile, history. */
  changedElsewhere: () => void;
  /** The user now measures in another unit: a load or distance typed in the old one would read as the new. */
  unitChanged: () => void;
  /** The live Session was finished, discarded or replaced: what was typed is forgotten. The screen, on its way out, stays as it is. */
  closed: () => void;
  /** Hears that the screen must be drawn again. */
  subscribe: (listener: () => void) => () => void;
  /** Hears every change, and which. */
  observe: (listener: (change: SessionChange) => void) => () => void;
}

const NONE: SessionDrafts = {};
const NONE_HELD: ReadonlyMap<string, SetLogEntry> = new Map();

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
  let held = NONE_HELD;
  let picked: string | null = null;
  let begun: number | null = null;
  let cutShort: Rest | null = null;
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
  const reread = () => {
    forget();
    pasts = new Map();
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
    picked: () => picked,
    pick(exerciseId) {
      if (picked === exerciseId) return;
      picked = exerciseId;
      tell("typed");
    },
    begun: () => begun,
    begin(at) {
      begun = at;
    },
    cutShort: () => cutShort,
    cut(rest) {
      cutShort = rest;
    },
    held: () => held,
    hold(setLogId, entry) {
      const others = [...held].filter(([id]) => id !== setLogId);
      held = new Map(entry ? [...others, [setLogId, entry]] : others);
      tell("typed");
    },
    takeHeld() {
      const taken = held;
      held = NONE_HELD;
      return taken;
    },
    past({ id, exerciseId }) {
      const past = pasts.get(id) ?? {
        previous: api.getPreviousPerformance(id),
        suggestion: api.getProgressionSuggestion(id),
        performances: api.getExerciseHistory(exerciseId),
        details: api.getExercise(exerciseId),
        rirAim: api.getRirAim(id),
      };
      pasts.set(id, past);
      return past;
    },
    reread,
    saved() {
      forget();
      tell("saved");
    },
    changedElsewhere() {
      reread();
      tell("saved");
    },
    unitChanged() {
      if (typed) {
        const inKm = new Set(api.getSession(typed.sessionId)?.exercises.flatMap((e) => (e.measure === "km" ? e.id : [])));
        const rows = Object.entries(typed.drafts).map(([id, table]): [string, ExerciseDraft] => [
          id,
          table.map((row) => {
            const { load: _load, amount, ...rest } = row.typed;
            return { ...row, typed: amount === undefined || inKm.has(id) ? rest : { ...rest, amount } };
          }),
        ]);
        typed = { ...typed, drafts: Object.fromEntries(rows) };
      }
      reread();
      tell("saved");
    },
    closed() {
      typed = null;
      picked = null;
      begun = null;
      cutShort = null;
      held = NONE_HELD;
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
