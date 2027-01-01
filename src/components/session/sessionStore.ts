import type { RirAim } from "../../domain/set-guidance";
import type { AppDataApi, Exercise } from "../../data/api";
import type { Session, SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import type { ExercisePerformance } from "../../domain/personal-records";
import type { Rest } from "../../domain/rest-timer";
import type { Kg } from "../../domain/units";
import type { SetDraft } from "../SetLogForm";
import { UNDO_MS } from "../useUndoableDelete";
import type { ExerciseDraft, ExerciseHistory } from "./setRows";

/** Each Session Exercise's table rows and what is typed into them, by its id. */
export type SessionDrafts = Readonly<Record<string, ExerciseDraft>>;

/** What was typed over a logged set. */
export type SetLogChanges = Partial<SetDraft> & { note?: string };

/** What is read of a Session Exercise's past: what fills and compares its sets, and the performances its records stand against. */
export interface Past extends ExerciseHistory {
  performances: ExercisePerformance[];
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  /** The RIR its sets are to end with; null for one added freestyle. */
  rirAim: RirAim | null;
}

/** An Exercise taken out of the Session, while that can still be taken back. */
interface Removal {
  sessionId: string;
  message: string;
  undo: () => void;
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
  /** The Set Logs of each round that ended, by the one that ended it: as they were then, whatever changes since. */
  rounds: () => ReadonlyMap<string, readonly string[]>;
  keepRound: (closing: string, setLogIds: readonly string[]) => void;
  forgetRound: (closing: string) => void;
  /**
   * Since when the Session Exercise has been the one to do next, so that a set's time can be counted from when it was turned to;
   * 0 for the first one looked at. Every reader of the live Session says which one is.
   */
  onShowSince: (exerciseId: string) => number;
  /**
   * How long the set under way takes to be probably done: `seconds`, unless what it took before had passed by `at`, which then
   * stays, so that a question once asked is not taken back or asked again as the numbers change. `set` names the set by its
   * Session Exercise and the moment it is counted from, `since`, so that a set begun or turned to anew is judged anew.
   */
  doneAfter: (set: { exerciseId: string; since: number }, seconds: number, at: number) => number;
  /** The Exercise removed last, for Undo's moment: kept here, as the player or the plan it was removed on may be gone by then. */
  removal: () => Removal | null;
  /** Offers to take back the removal, in place of an earlier one; null once it is taken. */
  offerRemoval: (removal: Removal | null) => void;
  /** What logged sets being edited now read, by Set Log: what follows from them does so before the edit is saved. */
  held: () => ReadonlyMap<string, SetLogEntry>;
  /** What is typed over a logged set, until that is left; the same object until something is. */
  editOf: (setLogId: string) => SetLogChanges;
  /** Keeps what is typed over a logged set, and holds what it then reads until the edit is completed; null where nothing is to be saved. */
  edit: (setLogId: string, typed: SetLogChanges, entry: SetLogEntry | null) => void;
  /** Forgets what is typed over the Set Log, or over all of them. */
  forgetEdits: (setLogId?: string) => void;
  /** What is held, to be saved, and held no longer. What was typed stays until it is left. */
  takeHeld: () => ReadonlyMap<string, SetLogEntry>;
  /** What history says of a Session Exercise. Derived when it is first asked for, never stored. */
  past: (exercise: SessionExercise) => Past;
  /**
   * Reads everything saved anew, telling nobody: for the screen as it opens. Past Sessions are edited from History, which the
   * screen is not beneath, so history is right for as long as it is up.
   */
  reread: () => void;
  /** Reads the Session anew, telling nobody; history stays. */
  renew: () => void;
  /** Something saved of the Session changed. */
  saved: () => void;
  /** Something the Session's sets are filled from changed outside it: a setting, the Gym Profile, history. */
  changedElsewhere: () => void;
  /** The user now measures in another unit: a load or distance typed in the old one would read as the new. */
  unitChanged: () => void;
  /** The live Session was finished, discarded or replaced: what was typed is forgotten. The screen, on its way out, stays as it is. */
  closed: () => void;
  /** Counts what `subscribe` tells of. */
  revision: () => number;
  /** Hears that the screen must be drawn again. */
  subscribe: (listener: () => void) => () => void;
  /** Hears every change, and which. */
  observe: (listener: (change: SessionChange) => void) => () => void;
}

const NONE: SessionDrafts = {};
const NONE_HELD: ReadonlyMap<string, SetLogEntry> = new Map();
const NONE_EDITED: ReadonlyMap<string, SetLogChanges> = new Map();
const UNTOUCHED: SetLogChanges = {};

const without = <T>(all: ReadonlyMap<string, T>, id: string): Map<string, T> => new Map([...all].filter(([other]) => other !== id));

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
  let edits = NONE_EDITED;
  let revision = 0;
  let picked: string | null = null;
  let begun: number | null = null;
  let cutShort: Rest | null = null;
  let onShow: { exerciseId: string; since: number } | null = null;
  let judged: { exerciseId: string; since: number; seconds: number } | null = null;
  let removal: Removal | null = null;
  let removalEnds: ReturnType<typeof setTimeout> | undefined;
  let pasts = new Map<string, Past>();
  let rounds = new Map<string, readonly string[]>();
  const screens = new Set<() => void>();
  const observers = new Set<(change: SessionChange) => void>();
  const redraw = () => {
    revision += 1;
    for (const listener of screens) listener();
  };
  const offerRemoval = (next: Removal | null) => {
    clearTimeout(removalEnds);
    removal = next;
    if (next) removalEnds = setTimeout(() => offerRemoval(null), UNDO_MS);
    redraw();
  };
  const tell = (change: SessionChange) => {
    if (change !== "closed") redraw();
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
    rounds: () => rounds,
    keepRound(closing, setLogIds) {
      rounds.set(closing, setLogIds);
    },
    forgetRound(closing) {
      rounds.delete(closing);
    },
    onShowSince(exerciseId) {
      if (onShow?.exerciseId !== exerciseId) onShow = { exerciseId, since: onShow ? Date.now() : 0 };
      return onShow.since;
    },
    doneAfter({ exerciseId, since }, seconds, at) {
      const passed = judged?.exerciseId === exerciseId && judged.since === since && since + judged.seconds * 1000 <= at;
      if (!passed) judged = { exerciseId, since, seconds };
      return judged!.seconds;
    },
    removal: () => removal,
    offerRemoval,
    held: () => held,
    editOf: (setLogId) => edits.get(setLogId) ?? UNTOUCHED,
    edit(setLogId, typing, entry) {
      edits = without(edits, setLogId).set(setLogId, typing);
      held = entry ? without(held, setLogId).set(setLogId, entry) : without(held, setLogId);
      tell("typed");
    },
    forgetEdits(setLogId) {
      if (setLogId === undefined ? edits.size === 0 : !edits.has(setLogId)) return;
      edits = setLogId === undefined ? NONE_EDITED : without(edits, setLogId);
      held = setLogId === undefined ? NONE_HELD : without(held, setLogId);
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
    renew: forget,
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
      edits = NONE_EDITED;
      reread();
      tell("saved");
    },
    closed() {
      typed = null;
      picked = null;
      begun = null;
      cutShort = null;
      onShow = null;
      judged = null;
      clearTimeout(removalEnds);
      removal = null;
      held = NONE_HELD;
      edits = NONE_EDITED;
      pasts = new Map();
      rounds = new Map();
      tell("closed");
    },
    revision: () => revision,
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
