import type { AppDataApi } from "../../data/api";
import type { PreviousSet, Session, SessionExercise, SetLogEntry } from "../../data/sessions";
import { adaptRest, type AdaptedRest } from "../../domain/adaptive-rest";
import { isHardSet } from "../../domain/progression";
import { adjustRest, restAfterSet, restTimerAt, storedRest } from "../../domain/rest-timer";
import type { SetLogInput } from "../../domain/set-log";
import { expectedExercise } from "../../domain/set-sequence";
import type { WeightUnit } from "../../domain/units";
import { sessionStoreOf, type SessionDrafts, type SessionStore } from "./sessionStore";
import {
  hasSetToLog,
  loggedAs,
  NO_DRAFT,
  setRows,
  type ExerciseDraft,
  type ExerciseHistory,
  type LoggedRow,
  type OpenRow,
} from "./setRows";

/** The Session Exercises still to do; those skipped or swapped out are shown apart. */
export const activeOf = (session: Session): SessionExercise[] => session.exercises.filter((e) => e.status === "active");

/** The Hard Sets of the Exercise last time. */
const setsLastTime = (past: ExerciseHistory) => past.previous?.sets.length ?? 0;

/** The Exercise the next set is expected on; once every set planned is logged, one where a set added by hand leaves one to log. */
export const currentOf = (store: SessionStore, active: readonly SessionExercise[], drafts: SessionDrafts): SessionExercise | null =>
  expectedExercise(active, (e) => setsLastTime(store.past(e))) ?? active.find((e) => hasSetToLog(drafts[e.id] ?? NO_DRAFT)) ?? null;

/** Where the Session stands: the rows of each Exercise still to do as they read, and the set expected next. */
export function sessionView(store: SessionStore, session: Session, drafts: SessionDrafts, unit: WeightUnit) {
  const held = store.held();
  const exercises = activeOf(session).map((exercise) => {
    const asTyped = exercise.setLogs.map((log) => ({ ...log, ...held.get(log.id) }));
    return { exercise, ...setRows(exercise, store.past(exercise), drafts[exercise.id] ?? NO_DRAFT, unit, asTyped) };
  });
  const current = currentOf(
    store,
    exercises.map((e) => e.exercise),
    drafts,
  );
  const upNext = exercises.find((e) => e.exercise.id === current?.id);
  const row = upNext?.rows.find((r): r is OpenRow => r.kind === "open");
  return {
    exercises,
    next: upNext && row ? { ...upNext, row } : null,
    ...setsOf(exercises.map((e) => ({ ...e, past: store.past(e.exercise) }))),
  };
}

/**
 * The Hard Sets done and those still planned: what the Set Prescriptions leave, the sets added by hand, and for an Exercise without
 * a Set Prescription as many as last time. Its table always has one more to log, which nobody planned.
 */
function setsOf(exercises: readonly { exercise: SessionExercise; rows: readonly (LoggedRow | OpenRow)[]; past: ExerciseHistory }[]) {
  let done = 0;
  let left = 0;
  for (const { exercise, rows, past } of exercises) {
    for (const [at, row] of rows.filter(isHardRow).entries()) {
      if (row.kind === "logged") done += 1;
      else if (exercise.prescription || row.removable || at < setsLastTime(past)) left += 1;
    }
  }
  return { done, left };
}

export const isHardRow = (row: LoggedRow | OpenRow): boolean => isHardSet(row.kind === "logged" ? row.log : row);

/** The rest due after `set`, done of `exercise` after its Set Logs in `earlier`. */
export function restDue(
  api: AppDataApi,
  { prescription, setLogs, loadType }: SessionExercise,
  set: SetLogInput,
  lastTime: PreviousSet | null,
  earlier: SessionExercise["setLogs"] = setLogs,
): AdaptedRest {
  const baseSeconds = prescription?.restSeconds ?? api.getDefaultRestSeconds();
  if (!api.getRestSettings().adaptRest) return { seconds: baseSeconds, reason: null };
  const before = earlier
    .filter((log) => isHardSet(log) && log.side === set.side)
    .sort((a, b) => a.recordedAt - b.recordedAt)
    .at(-1);
  const setBefore = before ? { ...before, loadType } : null;
  return adaptRest({ baseSeconds, set: { ...set, loadType }, prescription, lastTime, setBefore });
}

function record(api: AppDataApi, sessionId: string, exerciseId: string, entry: SetLogEntry, lastTime: PreviousSet | null, at: number) {
  // As saved now, not as last drawn: two taps in a row are two sets.
  const session = api.getSession(sessionId)!;
  const active = activeOf(session);
  const exercise = active.find((e) => e.id === exerciseId)!;
  const logged = api.recordSetLog(exerciseId, entry, at);
  const timer = restTimerAt(session.rest, at);
  const next = restAfterSet(timer, active, exerciseId, restDue(api, exercise, logged, lastTime), at);
  if (next !== timer) api.setRest(sessionId, storedRest(next));
  return logged;
}

/** Logs `entry` as a set of the Session Exercise at `at`, beside its table's rows, and starts the rest that follows it, if one does. */
export function logSet(api: AppDataApi, sessionId: string, exerciseId: string, entry: SetLogEntry, at: number): void {
  record(api, sessionId, exerciseId, entry, null, at);
  sessionStoreOf(api).saved();
}

/** Logs the set a table's open row stands for, as it reads or with the `entry` given, in its place; its rest follows, if one does. */
export function logRow(
  api: AppDataApi,
  sessionId: string,
  { exerciseId, table, row, entry = row.entry }: { exerciseId: string; table: ExerciseDraft; row: OpenRow; entry?: SetLogEntry },
  at: number,
): void {
  const store = sessionStoreOf(api);
  const logged = record(api, sessionId, exerciseId, entry, row.previous ?? null, at);
  store.setDraft(sessionId, exerciseId, loggedAs(table, row.key, logged.id));
  store.saved();
}

/**
 * Saves an edit of a Set Log. While the rest that followed it runs, that rest becomes the one due after the set as it now reads:
 * how hard a set was is often noted once the bar is down. What the user added or took off stays.
 */
export function updateSet(api: AppDataApi, sessionId: string, setLogId: string, entry: SetLogEntry, at: number): void {
  const store = sessionStoreOf(api);
  const session = api.getSession(sessionId)!;
  const exercise = session.exercises.find((e) => e.setLogs.some((log) => log.id === setLogId))!;
  const before = exercise.setLogs.find((log) => log.id === setLogId)!;
  const after = api.updateSetLog(setLogId, entry);
  const timer = restTimerAt(session.rest, at);
  if (timer.status === "running" && timer.startedAt === before.recordedAt) {
    const { rows } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exercise.id] ?? NO_DRAFT, api.getWeightUnit() ?? "kg");
    const lastTime = rows.find((row) => row.kind === "logged" && row.log.id === setLogId)?.previous ?? null;
    const earlier = exercise.setLogs.filter((log) => log.id !== setLogId && log.recordedAt <= before.recordedAt);
    const [was, is] = [before, after].map((set) => restDue(api, exercise, set, lastTime, earlier));
    if (was!.seconds !== is!.seconds || was!.reason !== is!.reason) {
      api.setRest(sessionId, storedRest(adjustRest({ ...timer, reason: is!.reason }, is!.seconds - was!.seconds, at)));
    }
  }
  store.saved();
}

/** Moves the end of the running rest by `seconds`; a rest that is over is left alone. */
export function moveRest(api: AppDataApi, sessionId: string, seconds: number, at: number): void {
  const timer = restTimerAt(api.getSession(sessionId)!.rest, at);
  if (timer.status !== "running") return;
  api.setRest(sessionId, storedRest(adjustRest(timer, seconds, at)));
  sessionStoreOf(api).saved();
}

/** Ends the rest, running or over, without a word. */
export function endRest(api: AppDataApi, sessionId: string): void {
  api.setRest(sessionId, null);
  sessionStoreOf(api).saved();
}
