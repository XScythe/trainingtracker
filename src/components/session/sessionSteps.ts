import type { AppDataApi } from "../../data/api";
import type { PreviousSet, Session, SessionExercise, SetLogEntry } from "../../data/sessions";
import { adaptRest, type AdaptedRest } from "../../domain/adaptive-rest";
import { isHardSet } from "../../domain/progression";
import { setGuidance, type SetGuidance } from "../../domain/set-guidance";
import { steppedLoad } from "../../domain/load-step";
import { adjustRest, isResting, pauseRest, restAfterSet, restTimerAt, resumeRest, storedRest } from "../../domain/rest-timer";
import type { SetLogInput } from "../../domain/set-log";
import { measured } from "../../domain/set-prescription";
import { expectedExercise } from "../../domain/set-sequence";
import { slotBlocks } from "../../domain/superset";
import { formatWeight, type Kg, type WeightUnit } from "../../domain/units";
import { recordsBySet } from "../../domain/live-comparison";
import { amountText } from "../SetLogForm";
import { sessionStoreOf, type Past, type SessionDrafts, type SessionStore } from "./sessionStore";
import {
  hasSetToLog,
  loggedAs,
  movedSets,
  NO_DRAFT,
  reopened,
  setRows,
  typeInto,
  type ExerciseDraft,
  type ExerciseHistory,
  type LoggedRow,
  type OpenRow,
} from "./setRows";

/** The Session Exercises still to do; those skipped or swapped out are shown apart. */
export const activeOf = (session: Session): SessionExercise[] => session.exercises.filter((e) => e.status === "active");

/** The Hard Sets of the Exercise last time. */
const setsLastTime = (past: ExerciseHistory) => past.previous?.sets.length ?? 0;

/**
 * The Exercise the next set is expected on; once every set planned is logged, one where a set added by hand leaves one to log. The
 * Exercise the user picked, or the Superset it is in, comes before the others while it has sets left.
 */
export function currentOf(store: SessionStore, active: readonly SessionExercise[], drafts: SessionDrafts): SessionExercise | null {
  const nextOf = (exercises: readonly SessionExercise[]) =>
    expectedExercise(exercises, (e) => setsLastTime(store.past(e))) ?? exercises.find((e) => hasSetToLog(drafts[e.id] ?? NO_DRAFT)) ?? null;
  const pickedId = store.picked();
  const picked = slotBlocks(active)
    .map((block) => (block.kind === "slot" ? [block.slot] : block.slots))
    .find((members) => members.some((e) => e.id === pickedId));
  return (picked && nextOf(picked)) ?? nextOf(active);
}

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

/** The set expected next, with the Exercise and the table it is in. */
export type NextSet = NonNullable<ReturnType<typeof sessionView>["next"]>;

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

/** The sets logged so far, each beside last time's, for how the Session stands against it. */
export const comparedSetsOf = (exercises: readonly { exercise: SessionExercise; rows: readonly (LoggedRow | OpenRow)[] }[]) =>
  exercises.map(({ exercise, rows }) => ({
    loadType: exercise.loadType,
    sets: rows.flatMap((row) => (row.kind === "logged" ? [{ now: row.log, before: row.previous ?? null }] : [])),
  }));

/** Which of its Exercise's sets a row is, e.g. "Set 2 of 4". */
export function placeOf(rows: readonly (LoggedRow | OpenRow)[], row: LoggedRow | OpenRow): string {
  if (!isHardRow(row)) return "Warm-up";
  const hard = rows.filter(isHardRow);
  return `Set ${hard.indexOf(row) + 1} of ${hard.length}`;
}

/** The Personal Records the Exercise's sets set in this Session, by Set Log. */
export const liveRecords = (
  { loadType, setLogs }: SessionExercise,
  { performances }: Past,
  session: { sessionId: string; startedAt: number; bodyWeightKg: Kg | null },
) => recordsBySet(performances, { ...session, loadType, setLogs: [...setLogs].sort((a, b) => a.recordedAt - b.recordedAt) });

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
  // From here the Session follows the set just logged.
  sessionStoreOf(api).pick(null);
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
  // Kept where its table shows it, also when a set after it was logged first and no table is on show.
  const exercise = api.getSession(sessionId)!.exercises.find((e) => e.id === exerciseId)!;
  const { rows } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exerciseId]!, api.getWeightUnit() ?? "kg");
  const moved = movedSets(rows);
  if (moved.length > 0) api.placeSetLogs(moved);
  store.saved();
}

/** Swaps a Session Exercise for another; where it was the one being done, the other is. */
export function swapExercise(
  api: AppDataApi,
  sessionId: string,
  sessionExerciseId: string,
  exerciseId: string,
  options: { updateWorkoutTemplate: boolean },
): void {
  const store = sessionStoreOf(api);
  const current = currentOf(store, activeOf(store.session(sessionId)), store.drafts(sessionId));
  const swapped = api.swapSessionExercise(sessionExerciseId, exerciseId, options);
  if (current?.id === sessionExerciseId) store.pick(swapped.id);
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
  if (isResting(timer) && timer.startedAt === before.recordedAt) {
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

/** Notes how hard a logged set was; its running rest follows. */
export function noteRir(api: AppDataApi, sessionId: string, log: SessionExercise["setLogs"][number], rir: number | null, at: number): void {
  const { id, setType, loadKg, side, measure, amount } = log;
  updateSet(api, sessionId, id, { setType, loadKg, side, rir, ...measured(measure, { amount }) }, at);
}

/** Takes back the set just logged, with the rest it started: its row is there to log again, with its numbers to be put right. */
export function undoSet(api: AppDataApi, sessionId: string, exercise: SessionExercise, log: SessionExercise["setLogs"][number]): void {
  const store = sessionStoreOf(api);
  const unit = api.getWeightUnit() ?? "kg";
  const { setType, rir, side, note } = log;
  const load = log.loadKg === null ? undefined : formatWeight(log.loadKg, unit);
  const typed = { load, amount: amountText(log, unit), setType, rir, side, note: note ?? "" };
  // The rows as they read, so that the set has one also after the app was opened again.
  const { table } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exercise.id] ?? NO_DRAFT, unit);
  api.deleteSetLog(log.id);
  api.setRest(sessionId, null);
  store.setDraft(sessionId, exercise.id, reopened(table, log.id, typed));
  store.pick(exercise.id);
  store.saved();
}

/** Moves the end of the running rest by `seconds`; a rest that is over is left alone. */
export function moveRest(api: AppDataApi, sessionId: string, seconds: number, at: number): void {
  const timer = restTimerAt(api.getSession(sessionId)!.rest, at);
  if (!isResting(timer)) return;
  api.setRest(sessionId, storedRest(adjustRest(timer, seconds, at)));
  sessionStoreOf(api).saved();
}

/** Holds the running rest where it is, or lets a paused one run on; a rest that is over is left alone. */
export function toggleRestPause(api: AppDataApi, sessionId: string, at: number): void {
  const timer = restTimerAt(api.getSession(sessionId)!.rest, at);
  if (!isResting(timer)) return;
  api.setRest(sessionId, storedRest(timer.status === "paused" ? resumeRest(timer, at) : pauseRest(timer, at)));
  sessionStoreOf(api).saved();
}

/** Ends the rest, running or over, without a word. */
export function endRest(api: AppDataApi, sessionId: string): void {
  api.setRest(sessionId, null);
  sessionStoreOf(api).saved();
}

/** The next set as Set Guidance puts it: its load or reps in the user's unit, to type into the sets it is for. */
export interface GuidedSets {
  guidance: SetGuidance;
  /** What to change, e.g. `{ load: "42.5" }`; null when nothing is. */
  typed: { load: string } | { amount: string } | null;
  /** The Exercise's sets still to do that do not read so yet. */
  rows: readonly OpenRow[];
  /** Whether the Exercise has a set left at all. */
  setsLeft: boolean;
}

/** What to do in the Exercise's next sets, from how many reps were left in the one just logged; null when that was not said. */
export function guidedSets(
  store: SessionStore,
  { exercise, rows }: { exercise: SessionExercise; rows: readonly (LoggedRow | OpenRow)[] },
  { log }: LoggedRow,
  unit: WeightUnit,
): GuidedSets | null {
  const past = store.past(exercise);
  const guidance = setGuidance(log, exercise.loadType, exercise.prescription, past.rirAim);
  if (guidance === null) return null;
  const left = rows.filter((row): row is OpenRow => row.kind === "open" && row.setType === "working" && row.side === log.side);
  let typed: GuidedSets["typed"] = null;
  if (guidance.kind === "heavier" || guidance.kind === "lighter") {
    const from = { profile: store.profile(), exercise: past.details };
    typed = { load: formatWeight(steppedLoad(from, log.loadKg!, guidance.kind === "heavier" ? "up" : "down", unit), unit) };
  } else if (guidance.kind === "more-reps") {
    typed = { amount: String(guidance.amount) };
  }
  const reads = (row: OpenRow) => typed === null || ("load" in typed ? row.load === typed.load : row.amount === typed.amount);
  return { guidance, typed, rows: left.filter((row) => !reads(row)), setsLeft: left.length > 0 };
}

/** Puts what the guidance says into the sets it is for. */
export function followGuidance(
  store: SessionStore,
  sessionId: string,
  { exercise, table }: { exercise: SessionExercise; table: ExerciseDraft },
  { typed, rows }: GuidedSets,
): void {
  if (typed === null) return;
  store.setDraft(
    sessionId,
    exercise.id,
    rows.reduce((draft, row) => typeInto(draft, row.key, typed), table),
  );
}
