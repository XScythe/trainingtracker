import type { AppDataApi } from "../../data/api";
import type { PreviousSet, Session, SessionExercise, SetLogEntry } from "../../data/sessions";
import { movedBodyWeightKg } from "../../domain/body-weight-share";
import { adaptRest, type AdaptedRest } from "../../domain/adaptive-rest";
import { isHardSet } from "../../domain/progression";
import { setGuidance, type SetGuidance } from "../../domain/set-guidance";
import { steppedLoad } from "../../domain/load-step";
import {
  adjustRest,
  isResting,
  pauseRest,
  restAfterSet,
  restTimerAt,
  resumeRest,
  startRest,
  storedRest,
  type Rest,
} from "../../domain/rest-timer";
import { setLogProblems, type SetLogInput } from "../../domain/set-log";
import { estimateLeftSeconds, estimateSeconds, setSeconds, type SessionLength } from "../../domain/session-length";
import { measured, type Measure } from "../../domain/set-prescription";
import { doneThisRound, endsRound, expectedExercise, roundClosedBy, roundSets, setsToDo } from "../../domain/set-sequence";
import { everInSuperset, restSource, slotBlocks } from "../../domain/superset";
import { formatWeight, km, type Kg, type WeightUnit } from "../../domain/units";
import { recordsBySet } from "../../domain/live-comparison";
import { amountText } from "../SetLogForm";
import { sessionStoreOf, type Past, type SessionDrafts, type SessionStore } from "./sessionStore";
import {
  addRow,
  hasAddedToLog,
  hasWarmUpToDo,
  loggedAs,
  movedSets,
  NO_DRAFT,
  removeRow,
  reopened,
  setRows,
  setsExpected,
  typeInto,
  withoutAdded,
  withoutExpected,
  withoutWarmUps,
  type ExerciseDraft,
  type LoggedRow,
  type OpenRow,
} from "./setRows";

/** One Exercise of the live Session as its sets read now. What is done to a set names the reading it was seen in. */
export interface ExerciseSetsRead {
  exercise: SessionExercise;
  rows: readonly (LoggedRow | OpenRow)[];
  /** The live Session's own: what a change of these sets starts from. */
  table: ExerciseDraft;
}

/** The set expected next, with the Exercise it is of. */
export type NextSet = ExerciseSetsRead & { row: OpenRow };

/**
 * The moment of the set a rest follows, the one logged last by the time the rest began; undefined where none is left. A rest gone back
 * to began after its set, and a set logged since without a rest of its own is not what it follows.
 */
const followedBy = ({ exercises }: Session, { startedAt }: Rest): number | undefined =>
  exercises
    .flatMap((e) => e.setLogs.map(({ recordedAt }) => recordedAt))
    .filter((at) => at <= startedAt)
    .sort((a, b) => b - a)[0];

/** The Session Exercises still to do; those skipped or swapped out are shown apart. */
export const activeOf = (session: Session): SessionExercise[] => session.exercises.filter((e) => e.status === "active");

/**
 * The one of `exercises` a set is expected on: of those planned, else where a set added by hand leaves one to log. A member of a
 * Superset takes its turn for every set its round waits for. */
const nextOf = (store: SessionStore, exercises: readonly SessionExercise[], drafts: SessionDrafts): SessionExercise | null =>
  expectedExercise(
    exercises,
    (e) => setsExpected(e, store.past(e), drafts[e.id] ?? NO_DRAFT),
    (e) =>
      turnOf(exercises, e.id).length > 1
        ? setsToDo(roundMember(store, e, drafts)).some(isHardSet)
        : hasAddedToLog(e, drafts[e.id] ?? NO_DRAFT),
  );

/**
 * The same for one the user turns to: an Exercise without a Set Prescription has another set to do for as long as they like, however
 * many it had last time.
 */
const nextWhenPicked = (store: SessionStore, members: readonly SessionExercise[], drafts: SessionDrafts): SessionExercise | null =>
  nextOf(store, members, drafts) ?? members.find((e) => e.prescription === null) ?? null;

/** What is done in turn: each Exercise by itself, and the members of each Superset together. */
const turnsOf = (active: readonly SessionExercise[]): SessionExercise[][] =>
  slotBlocks(active).map((block) => (block.kind === "slot" ? [block.slot] : block.slots));

/**
 * The Exercise the next set is expected on; a set added by hand to the one done last comes before another Exercise, and one added
 * elsewhere once every set planned is logged. The Exercise the user picked, or the Superset it is in, comes before the others while it
 * has sets left.
 */
function currentOf(store: SessionStore, active: readonly SessionExercise[], drafts: SessionDrafts): SessionExercise | null {
  const pickedId = store.picked();
  // Warm-ups begun are done to the end, also by one of a Superset, whose Hard Sets take turns.
  const lastAt = Math.max(...active.map(lastSetAt));
  const warming = active.find((e) => lastAt > 0 && lastSetAt(e) === lastAt && hasWarmUpToDo(drafts[e.id] ?? NO_DRAFT));
  if (pickedId === null && warming) return warming;
  const picked = turnsOf(active).find((members) => members.some((e) => e.id === pickedId));
  // Of a Superset, the member picked comes first, so that it can be done before its turn.
  const chosen = picked?.find((e) => e.id === pickedId);
  const under = lastAt > 0 ? turnsOf(active).find((members) => members.some((e) => lastSetAt(e) === lastAt)) : undefined;
  return (
    (chosen && nextWhenPicked(store, [chosen], drafts)) ??
    (picked && nextWhenPicked(store, picked, drafts)) ??
    (under && nextOf(store, under, drafts)) ??
    nextOf(store, active, drafts)
  );
}

/** When a set of the Exercise was logged last; 0 before the first. */
const lastSetAt = ({ setLogs }: SessionExercise) => Math.max(0, ...setLogs.map(({ recordedAt }) => recordedAt));

/**
 * The Exercise done last, where nobody planned its sets: it goes on for as long as the user likes, also past as many as last time, in
 * the rest after a set and in the set begun after that. A Session come back to with neither has nothing left to do.
 */
function openEnded(store: SessionStore, { rest, exercises }: Session): SessionExercise | null {
  if (rest === null && store.begun() === null) return null;
  const last = [...exercises].sort((a, b) => lastSetAt(b) - lastSetAt(a))[0];
  return last?.status === "active" && last.setLogs.length > 0 && last.prescription === null ? last : null;
}

/**
 * The Exercises before and after `current` that can be turned to, by the Session's order: those with a set to do. A Superset counts as
 * one, as its members are done in turn. Null where there is none.
 */
export function neighboursOf(
  store: SessionStore,
  active: readonly SessionExercise[],
  drafts: SessionDrafts,
  current: SessionExercise,
): { previous: SessionExercise | null; next: SessionExercise | null } {
  const turns = turnsOf(active);
  const at = turns.findIndex((members) => members.some((e) => e.id === current.id));
  const toDo = (members: readonly SessionExercise[]) => nextWhenPicked(store, members, drafts) ?? [];
  return {
    previous: turns.slice(0, at).flatMap(toDo).at(-1) ?? null,
    next: turns.slice(at + 1).flatMap(toDo)[0] ?? null,
  };
}

/** The Exercise the Session goes on to once no more sets of `current` are wanted: one with sets left, those after it first. */
export function onwardOf(store: SessionStore, active: readonly SessionExercise[], drafts: SessionDrafts, current: SessionExercise) {
  const turns = turnsOf(active);
  const at = turns.findIndex((members) => members.some((e) => e.id === current.id));
  return nextOf(store, turns.slice(at + 1).flat(), drafts) ?? nextOf(store, turns.slice(0, at).flat(), drafts);
}

/**
 * What a set of `next` is after one of `done`: the next of the `same` Exercise, the next `round` of a Superset, one `beyond` those
 * planned or expected of it, which the user goes on with or not, or a change to `another`.
 */
export function comesAfter(
  active: readonly SessionExercise[],
  done: SessionExercise | undefined,
  next: SessionExercise,
  beyond: boolean,
): "same" | "round" | "beyond" | "another" {
  if (done === undefined) return "same";
  // Skipped or swapped out during its own rest.
  if (done.status !== "active") return "another";
  if (done.id === next.id) {
    // A warm-up is followed by what it warms up for.
    const warmedUp = [...done.setLogs].sort((a, b) => a.recordedAt - b.recordedAt).at(-1)?.setType === "warm-up";
    return beyond && !warmedUp ? "beyond" : "same";
  }
  return turnsOf(active).some((members) => members.some((e) => e.id === done.id) && members.some((e) => e.id === next.id))
    ? "round"
    : "another";
}

/**
 * The moment the set under way was begun: the end of its rest, or Start, or the set before it where no rest followed; null where nothing
 * says it. For a Session whose rest is over: while it runs or is held no set is under way.
 */
export function setBegunAt(store: SessionStore, { rest }: Session): number | null {
  const begun = store.begun();
  return rest === null ? begun : Math.max(rest.endsAt, begun ?? 0);
}

/** An Exercise's rows, and all they and what is offered beside them were read from. */
interface RowsRead {
  from: readonly unknown[];
  read: ExerciseSetsRead;
}
const lastRead = new WeakMap<SessionExercise, RowsRead>();

/**
 * The rows of an Exercise as they read, those of its logged sets being edited too: the same object until something of its own changes,
 * so that a digit typed draws one table again and not every one.
 */
function rowsOf(store: SessionStore, exercise: SessionExercise, drafts: SessionDrafts, unit: WeightUnit): ExerciseSetsRead {
  const held = store.held();
  const past = store.past(exercise);
  const draft = drafts[exercise.id] ?? NO_DRAFT;
  const edited = exercise.setLogs.flatMap(({ id }) => [held.get(id), store.editOf(id)]);
  const from = [past, store.profile(), draft, unit, ...edited];
  const last = lastRead.get(exercise);
  if (last && last.from.length === from.length && last.from.every((value, i) => value === from[i])) return last.read;
  const asTyped = exercise.setLogs.map((log) => ({ ...log, ...held.get(log.id) }));
  const read = { exercise, ...setRows(exercise, past, draft, unit, asTyped) };
  lastRead.set(exercise, { from, read });
  return read;
}

/**
 * Whether `set`, done of the Exercise `id`, ends its round, which a rest follows (`endsRound`). The sets still to do are those
 * its Superset's tables plan or had added by hand.
 */
export function roundOver(
  store: SessionStore,
  exercises: readonly SessionExercise[],
  drafts: SessionDrafts,
  id: string,
  set: Pick<SetLogInput, "setType" | "side">,
): boolean {
  return endsRound(roundMembers(store, exercises, drafts, id), id, set);
}

/** The Exercises done in turn with `id`, itself among them: its Superset's, or it alone. */
const turnOf = (active: readonly SessionExercise[], id: string): SessionExercise[] =>
  turnsOf(active).find((members) => members.some((e) => e.id === id)) ?? [];

/** The members of the Superset of `id`, as its rounds are judged. */
const roundMembers = (store: SessionStore, exercises: readonly SessionExercise[], drafts: SessionDrafts, id: string) =>
  everInSuperset(exercises, id)
    .filter((e) => e.status !== "swapped")
    .map((e) => roundMember(store, e, drafts));

function roundMember(store: SessionStore, exercise: SessionExercise, drafts: SessionDrafts) {
  const draft = drafts[exercise.id] ?? NO_DRAFT;
  const past = store.past(exercise);
  // The unit changes no row's place, Set Type or side.
  const { rows } = setRows(exercise, past, draft, "kg");
  return {
    id: exercise.id,
    logged: exercise.setLogs,
    open: rows.filter((row): row is OpenRow => row.kind === "open"),
    expected: exercise.prescription === null ? setsExpected(exercise, past, draft) : null,
    skipped: exercise.status !== "active",
  };
}

/** Keeps which Set Logs the round that `setLogId` ended held, to be asked about in its rest. */
function keepRound(store: SessionStore, exercises: readonly SessionExercise[], setLogId: string): void {
  const own = exercises.find((e) => e.setLogs.some((log) => log.id === setLogId))!;
  store.keepRound(setLogId, roundSets(everInSuperset(exercises, own.id).map(logsOf), setLogId, askedBefore(store, exercises, setLogId)));
}

const logsOf = ({ setLogs }: SessionExercise) => ({ logged: setLogs });

/** The Set Logs asked about with another round than the one `closing` ended. */
function askedBefore(store: SessionStore, exercises: readonly SessionExercise[], closing: string): Set<string> {
  const logged = new Set(exercises.flatMap((e) => e.setLogs.map((log) => log.id)));
  // A round whose last set was taken back was not one.
  return new Set([...store.rounds()].flatMap(([last, ids]) => (last !== closing && logged.has(last) ? ids : [])));
}

/**
 * Makes a change that takes sets out of the rounds of the Exercises `ids` without logging one. Where that ends the round of a
 * Superset's latest set, the rest that follows a round runs from that set, if it is not over already and no set of another
 * Exercise was logged since: that one's rest stands. Returns what takes the rest back.
 */
function closingRounds(api: AppDataApi, sessionId: string, ids: readonly string[], change: () => void, at: number): () => void {
  const store = sessionStoreOf(api);
  const read = () => api.getSession(sessionId)!;
  const before = read();
  const supersets = [...new Map(ids.map((id) => [everInSuperset(before.exercises, id)[0]!.id, id])).values()];
  const were = supersets.map((id) => roundMembers(store, before.exercises, store.drafts(sessionId), id));
  change();
  const { exercises } = read();
  let takeBack = () => {};
  for (const [i, id] of supersets.entries()) {
    const closed = roundClosedBy(were[i]!, roundMembers(store, exercises, store.drafts(sessionId), id));
    if (!closed) continue;
    keepRound(store, exercises, closed.setLogId);
    const exercise = exercises.find((e) => e.id === closed.memberId)!;
    const log = exercise.setLogs.find((l) => l.id === closed.setLogId)!;
    const { rows } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exercise.id] ?? NO_DRAFT, "kg");
    const lastTime = rows.find((row) => row.kind === "logged" && row.log.id === log.id)?.previous ?? null;
    const earlier = exercise.setLogs.filter((l) => l.id !== log.id && l.recordedAt <= log.recordedAt);
    const timer = startRest(restDue(api, exercises, exercise, log, lastTime, earlier), log.recordedAt);
    const rest = storedRest(timer);
    const latest = log.recordedAt >= Math.max(...exercises.map(lastSetAt));
    const started = latest && rest !== null && rest.endsAt > at;
    if (started) api.setRest(sessionId, rest);
    takeBack = () => {
      store.forgetRound(log.id);
      if (started && read().rest?.startedAt === log.recordedAt) api.setRest(sessionId, before.rest);
    };
  }
  return takeBack;
}

/**
 * Where the Session stands: the rows of each Exercise still to do as they read, and the set expected next. One nobody planned
 * is offered when nothing else is left; with `planned`, for the whole plan, it is not.
 */
export function sessionView(
  store: SessionStore,
  session: Session,
  drafts: SessionDrafts,
  unit: WeightUnit,
  { planned = false }: { planned?: boolean } = {},
) {
  const active = activeOf(session);
  const exercises = active.map((exercise) => rowsOf(store, exercise, drafts, unit));
  // What was done before an Exercise was skipped or swapped away counts as done; what it still had to do does not.
  const leftBehind = session.exercises
    .filter((e) => e.status !== "active" && e.setLogs.length > 0)
    .map((e) => rowsOf(store, e, drafts, unit))
    .map((e) => ({ ...e, rows: e.rows.filter((row) => row.kind === "logged") }));
  const counted = [...exercises, ...leftBehind];
  const due = currentOf(store, active, drafts);
  const current = due ?? (planned ? null : openEnded(store, session));
  const upNext = exercises.find((e) => e.exercise.id === current?.id);
  const row = upNext?.rows.find((r): r is OpenRow => r.kind === "open");
  return {
    exercises,
    next: upNext && row ? { ...upNext, row } : null,
    /** The Exercise a set is expected on, one nobody planned the sets of left out. */
    due,
    /** The rest, where there is a set to rest for: also one nobody planned, which `planned` leaves out of `next`. */
    rest: (due ?? openEnded(store, session)) && session.rest,
    /** The Exercises with sets that count: those to do, and those left with sets logged. */
    counted,
    ...setsOf(counted.map((e) => ({ ...e, expected: setsExpected(e.exercise, store.past(e.exercise), e.table) }))),
  };
}

/**
 * The set just done, then the sets of the same round of its Superset, each with the Exercise and the rows it is in: those had no rest to
 * be asked about in. It is the one the rest follows, or with none under way the one logged last, and alone `closing`. Empty where
 * it is not known. The Exercise may have been skipped since.
 */
export function setsJustDone(store: SessionStore, session: Session, drafts: SessionDrafts, unit: WeightUnit, resting: boolean) {
  const { rest, exercises } = session;
  const doneAt = (moment: number) => exercises.find((e) => e.setLogs.some(({ recordedAt }) => recordedAt === moment));
  const at = (resting && rest ? followedBy(session, rest) : undefined) ?? Math.max(...exercises.map(lastSetAt));
  const done = doneAt(at);
  if (!done) return [];
  const closing = done.setLogs.findLast(({ recordedAt }) => recordedAt === at)!.id;
  // As it was when the round ended; after the app was opened again, as the Set Logs say.
  const round = new Set(
    store.rounds().get(closing) ??
      roundSets(everInSuperset(exercises, done.id).map(logsOf), closing, askedBefore(store, exercises, closing)),
  );
  return [done, ...exercises.filter((e) => e.id !== done.id)].flatMap((exercise) => {
    if (!exercise.setLogs.some(({ id }) => round.has(id))) return [];
    const of = rowsOf(store, exercise, drafts, unit);
    const rows = of.rows.filter((r): r is LoggedRow => r.kind === "logged" && round.has(r.log.id));
    return rows.map((row) => ({ of, row, closing: row.log.id === closing }));
  });
}

/**
 * The Hard Sets done and those still planned: what the Set Prescriptions leave, the sets added by hand, and for an Exercise without
 * a Set Prescription as many as are expected of it. Its table always has one more to log, which nobody planned.
 */
function setsOf(exercises: readonly { exercise: SessionExercise; rows: readonly (LoggedRow | OpenRow)[]; expected: number }[]) {
  const sets = exercises.map(({ exercise, rows, expected }) => ({ exercise, ...hardSetsOf(exercise, rows, expected) }));
  return { sets, done: sets.reduce((sum, { done }) => sum + done, 0), left: sets.reduce((sum, { left }) => sum + left, 0) };
}

/** What one set of an Exercise nobody planned is taken to be. */
const UNPLANNED: Record<Measure, Parameters<typeof setSeconds>[0]> = {
  reps: { measure: "reps", min: 10, max: 10 },
  seconds: { measure: "seconds", min: 45, max: 45 },
  km: { measure: "km", min: km(1), max: km(1) },
};

/** What the time of a Session is judged by, from the sets of its Exercises as `sessionView` counts them. */
export function sessionLengthOf(api: AppDataApi, session: Session, sets: ReturnType<typeof sessionView>["sets"]): SessionLength {
  const defaultRest = api.getDefaultRestSeconds();
  const exercises = sets.map(({ exercise, done, left }) => {
    const { id, supersetId, unilateral, prescription, measure, status } = exercise;
    return {
      id,
      unilateral,
      // One left behind is no longer done in turns with the others.
      supersetId: status === "active" ? supersetId : null,
      sets: done + left,
      left,
      setSeconds: setSeconds(prescription ?? UNPLANNED[measure]),
      restSeconds: prescribedRest(session.exercises, exercise) ?? defaultRest,
    };
  });
  // Cardio is planned nowhere, so what was done of it adds to what the sets take.
  const cardio = session.cardioLogs.reduce((sum, { durationSeconds }) => sum + durationSeconds, 0);
  const all = estimateSeconds(exercises);
  return {
    expectedMinutes: session.expectedMinutes,
    allSeconds: all && all + cardio,
    leftSeconds: estimateLeftSeconds(exercises),
    planned: session.workoutTemplateId !== null,
    begun: exercises.some((e) => e.left < e.sets),
  };
}

/** The same of one Exercise, of which `expected` sets are expected without a Set Prescription. */
export function hardSetsOf(exercise: SessionExercise, rows: readonly (LoggedRow | OpenRow)[], expected: number) {
  let done = 0;
  let left = 0;
  for (const [at, row] of rows.filter(isHardRow).entries()) {
    if (row.kind === "logged") done += 1;
    else if (exercise.prescription || row.extra || at < expected) left += 1;
  }
  return { done, left };
}

export const isHardRow = (row: LoggedRow | OpenRow): boolean => isHardSet(row.kind === "logged" ? row.log : row);

/** The sets logged so far, each beside last time's, for how the Session stands against it. */
export const comparedSetsOf = (exercises: readonly { exercise: SessionExercise; rows: readonly (LoggedRow | OpenRow)[] }[]) =>
  exercises.map(({ exercise, rows }) => ({
    loadType: exercise.loadType,
    bodyWeightShare: exercise.bodyWeightShare,
    sets: rows.flatMap((row) => (row.kind === "logged" ? [{ now: row.log, before: row.previous ?? null }] : [])),
  }));

/** The side a set was or is to be done on. */
const sideOf = (row: LoggedRow | OpenRow) => (row.kind === "logged" ? row.log.side : row.side);

/**
 * Which of its Exercise's sets the next one is, e.g. "Set 2 of 4": of its own side, where each side has sets. Without a Set Prescription
 * nobody said how many there are, and it is just "Set 2".
 */
export function placeOf({ exercise, rows, row }: Pick<NextSet, "exercise" | "rows" | "row">): string {
  if (!isHardRow(row)) {
    const warmUps = rows.filter((other) => !isHardRow(other) && sideOf(other) === sideOf(row));
    return warmUps.length === 1 ? "Warm-up" : `Warm-up ${warmUps.indexOf(row) + 1} of ${warmUps.length}`;
  }
  const hard = rows.filter((other) => isHardRow(other) && sideOf(other) === sideOf(row));
  const place = `Set ${hard.indexOf(row) + 1}`;
  return exercise.prescription ? `${place} of ${hard.length}` : place;
}

/** The Personal Records the Exercise's sets set in this Session, by Set Log. */
export const liveRecords = (
  { loadType, setLogs, bodyWeightShare }: SessionExercise,
  { performances }: Past,
  { bodyWeightKg, ...session }: { sessionId: string; startedAt: number; bodyWeightKg: Kg | null },
) =>
  recordsBySet(performances, {
    ...session,
    bodyWeightKg: movedBodyWeightKg(bodyWeightKg, { bodyWeightShare }),
    loadType,
    setLogs: [...setLogs].sort((a, b) => a.recordedAt - b.recordedAt),
  });

/** The seconds the Set Prescriptions give the rest after a set of `exercise`: in a Superset, those of its last Exercise. */
const prescribedRest = (exercises: readonly SessionExercise[], { id }: SessionExercise) =>
  restSource(exercises, id).prescription?.restSeconds;

/** The rest due after `set`, done of `exercise`, one of the Session's `exercises`, after its Set Logs in `earlier`. */
export function restDue(
  api: AppDataApi,
  exercises: readonly SessionExercise[],
  exercise: SessionExercise,
  set: SetLogInput,
  lastTime: PreviousSet | null,
  earlier: SessionExercise["setLogs"] = exercise.setLogs,
): AdaptedRest {
  const { prescription, loadType } = exercise;
  const baseSeconds = prescribedRest(exercises, exercise) ?? api.getDefaultRestSeconds();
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
  const store = sessionStoreOf(api);
  const ends = roundOver(store, session.exercises, store.drafts(sessionId), exerciseId, logged);
  if (ends) keepRound(store, api.getSession(sessionId)!.exercises, logged.id);
  const next = restAfterSet(timer, ends, restDue(api, session.exercises, exercise, logged, lastTime), at);
  if (next !== timer) api.setRest(sessionId, storedRest(next));
  // From here the Session follows the set just logged; without a rest after it, the next one begins at once.
  store.begin(next === timer || next.status === "idle" ? at : null);
  store.pick(null);
  store.cut(null);
  return logged;
}

/** Logs `entry` as a set of the Session Exercise at `at`, beside its table's rows, and starts the rest that follows it, if one does. */
export function logSet(api: AppDataApi, sessionId: string, exerciseId: string, entry: SetLogEntry, at: number): void {
  record(api, sessionId, exerciseId, entry, null, at);
  sessionStoreOf(api).saved();
}

/**
 * Logs the set a table's open row stands for, as it reads or with the `entry` given, in its place; its rest follows, if one does.
 * Returns the Set Log's id.
 */
export function logRow(
  api: AppDataApi,
  sessionId: string,
  { exerciseId, table, row, entry = row.entry }: { exerciseId: string; table: ExerciseDraft; row: OpenRow; entry?: SetLogEntry },
  at: number,
): string {
  const store = sessionStoreOf(api);
  const logged = record(api, sessionId, exerciseId, entry, row.previous ?? null, at);
  const after = loggedAs(table, row.key, logged.id);
  // The first Hard Set ends the warming up, also where some of it was left out.
  store.setDraft(sessionId, exerciseId, isHardSet(entry) ? withoutWarmUps(after) : after);
  // Kept where its table shows it, also when a set after it was logged first and no table is on show.
  const exercise = api.getSession(sessionId)!.exercises.find((e) => e.id === exerciseId)!;
  const { rows } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exerciseId]!, api.getWeightUnit() ?? "kg");
  const moved = movedSets(rows);
  if (moved.length > 0) api.placeSetLogs(moved);
  store.saved();
  return logged.id;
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
 * how hard a set was is often noted once the bar is down.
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
    const [was, is] = [before, after].map((set) => restDue(api, session.exercises, exercise, set, lastTime, earlier));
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

/** Puts right how much a logged set counted, in its measure; its running rest follows. What cannot be saved changes nothing. */
export function noteAmount(
  api: AppDataApi,
  sessionId: string,
  { loadType, unilateral }: SessionExercise,
  log: SessionExercise["setLogs"][number],
  amount: number,
  at: number,
): void {
  const { id, setType, loadKg, side, rir, measure } = log;
  const entry = { setType, loadKg, side, rir, ...measured(measure, { amount }) };
  if (setLogProblems(entry, loadType, unilateral).length === 0) updateSet(api, sessionId, id, entry, at);
}

/**
 * The Exercises `current` is done in turn with, itself or its Superset's, that still have planned sets to do: what going on from it
 * now would leave out.
 */
export function leftOf(store: SessionStore, active: readonly SessionExercise[], drafts: SessionDrafts, current: SessionExercise) {
  const turn = turnsOf(active).find((members) => members.some((e) => e.id === current.id)) ?? [];
  return turn.filter((e) => {
    const { rows } = setRows(e, store.past(e), drafts[e.id] ?? NO_DRAFT, "kg");
    // Without a Set Prescription only what is usual says how many there are, which the user need not reach.
    return e.prescription !== null && rows.some((row) => row.kind === "open" && !row.extra && isHardRow(row));
  });
}

/** Whether `next` is a set beyond those planned or expected of its Exercise: one more, because the user wants it. */
export const isBeyond = (store: SessionStore, { exercise, table, rows, row }: NextSet): boolean =>
  isHardRow(row) &&
  (row.extra ||
    (exercise.prescription === null && hardSetsOf(exercise, rows, setsExpected(exercise, store.past(exercise), table)).left === 0));

/** Gives an Exercise one set more, after those it has. */
function addSet(api: AppDataApi, sessionId: string, exercise: SessionExercise): void {
  const store = sessionStoreOf(api);
  const { table } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exercise.id] ?? NO_DRAFT, "kg");
  store.setDraft(sessionId, exercise.id, addRow(table, exercise));
}

/** Makes one more set of an Exercise that is done the one to do next. The rest runs on. */
export function anotherSet(api: AppDataApi, sessionId: string, exercise: SessionExercise): void {
  // Without a Set Prescription its table has one more already.
  if (exercise.prescription !== null) addSet(api, sessionId, exercise);
  sessionStoreOf(api).pick(exercise.id);
}

/** Goes on from `current`, whose planned sets are done, to `next`: what was added to it, or to its Superset, is no longer to do. */
export function goOn(api: AppDataApi, sessionId: string, current: SessionExercise, next: SessionExercise): void {
  const store = sessionStoreOf(api);
  const drafts = store.drafts(sessionId);
  const turn = turnsOf(activeOf(store.session(sessionId))).find((members) => members.some((e) => e.id === current.id)) ?? [];
  const drop = () => {
    for (const e of turn) {
      const draft = drafts[e.id] ?? NO_DRAFT;
      if (hasAddedToLog(e, draft)) store.setDraft(sessionId, e.id, withoutAdded(draft));
    }
  };
  closingRounds(
    api,
    sessionId,
    turn.map((e) => e.id),
    drop,
    Date.now(),
  );
  store.pick(next.id);
  store.saved();
}

/** Takes a set still to log away: one beside the plan by itself, a planned one by planning one less in this Session. */
export function removeSet(
  api: AppDataApi,
  sessionId: string,
  exercise: SessionExercise,
  table: ExerciseDraft,
  { key, extra }: OpenRow,
): void {
  const store = sessionStoreOf(api);
  const { id, prescription } = exercise;
  const remove = () => {
    if (!extra && prescription) api.setPlannedSets(id, prescription.sets - 1);
    store.setDraft(sessionId, id, !extra && prescription === null ? withoutExpected(table, key) : removeRow(table, key));
  };
  closingRounds(api, sessionId, [id], remove, Date.now());
  store.saved();
}

/** Has `other` done back to back with `exercise`, or, with none, the Exercises of its Superset one after the other again. */
export function changeSuperset(api: AppDataApi, sessionId: string, exercise: SessionExercise, other: SessionExercise | null): void {
  if (other) api.joinSessionSuperset(exercise.id, other.id);
  else if (exercise.supersetId !== null) api.splitSessionSuperset(sessionId, exercise.supersetId);
  sessionStoreOf(api).saved();
}

/** The Set Log the set to do would be, as long as it is not one. */
const UNSAVED = "unsaved";

/** The Exercise the set after `next` would be of, were `next` logged now; null where there is none. */
function followingOf(
  store: SessionStore,
  active: readonly SessionExercise[],
  drafts: SessionDrafts,
  { exercise, table, row }: NextSet,
): SessionExercise | null {
  const after = loggedAs(table, row.key, UNSAVED);
  const hard = isHardSet(row.entry);
  const draft = hard ? withoutWarmUps(after) : after;
  // Warm-ups begun are done to the end.
  if (!hard && hasWarmUpToDo(draft)) return exercise;
  const log = { ...row.entry, id: UNSAVED, side: row.side, note: row.note, recordedAt: Number.MAX_SAFE_INTEGER, place: row.number - 1 };
  const then = active.map((e) => (e.id === exercise.id ? { ...e, setLogs: [...e.setLogs, log] } : e));
  const now = { ...drafts, [exercise.id]: draft };
  const found = nextOf(store, turnOf(then, exercise.id), now) ?? nextOf(store, then, now);
  return active.find((e) => e.id === found?.id) ?? null;
}

/** One Exercise of the Superset on show. */
export interface SupersetMemberRead {
  of: ExerciseSetsRead;
  /** The set it does next; null once it has none left. */
  row: OpenRow | null;
  /** Its Hard Set logged last. */
  last: LoggedRow | null;
  /** Whether it is done with the round under way, or with all its sets. */
  done: boolean;
}

/** The Superset `next` is a set of, as its screen shows it; null where it is done by itself. */
export function supersetOnShow(
  store: SessionStore,
  active: readonly SessionExercise[],
  drafts: SessionDrafts,
  exercises: readonly ExerciseSetsRead[],
  next: NextSet,
): { id: string; members: SupersetMemberRead[]; follows: SessionExercise | null } | null {
  const turn = supersetOf(active, next.exercise);
  if (turn.length === 0) return null;
  const toDo = (e: SessionExercise) => nextWhenPicked(store, [e], drafts) !== null;
  const done = new Set(doneThisRound(turn, toDo));
  const members = turn.map((exercise) => {
    const of = exercises.find((e) => e.exercise.id === exercise.id)!;
    return {
      of,
      row: toDo(exercise) ? (of.rows.find((row): row is OpenRow => row.kind === "open") ?? null) : null,
      last: of.rows.findLast((row): row is LoggedRow => row.kind === "logged" && isHardRow(row)) ?? null,
      done: done.has(exercise),
    };
  });
  return { id: next.exercise.supersetId!, members, follows: followingOf(store, active, drafts, next) };
}

/** The Exercises of the Superset `exercise` is in, in order; empty where it is in none. */
export const supersetOf = (active: readonly SessionExercise[], exercise: SessionExercise): SessionExercise[] => {
  const members = turnsOf(active).find((turn) => turn.some((e) => e.id === exercise.id)) ?? [];
  return members.length > 1 ? members : [];
};

/**
 * Leaves out what `exercises` still have to do, with the sets logged on them kept; where that ends a round, its rest starts.
 * Returns what takes that rest back. */
export function skipExercises(api: AppDataApi, sessionId: string, exercises: readonly SessionExercise[]): () => void {
  const ids = exercises.map((e) => e.id);
  const skip = () => {
    for (const id of ids) api.skipSessionExercise(id);
  };
  return closingRounds(api, sessionId, ids, skip, Date.now());
}

/** Takes that back: they are to do again, from the first of them on. One that came back since, with a set undone, stays as it is. */
export function bringBack(api: AppDataApi, sessionId: string, ids: readonly string[]): void {
  for (const { id, status } of api.getSession(sessionId)!.exercises) {
    if (status === "skipped" && ids.includes(id)) api.unskipSessionExercise(id);
  }
  const store = sessionStoreOf(api);
  store.pick(ids[0] ?? null);
  store.saved();
}

/**
 * Takes an Exercise out of the Session with its Set Logs, and with the rest that followed one of them. Where it was the one being
 * done, what comes after it is; any other set to do stays the one. Returns what puts it back, the one being done again if it was.
 */
export function removeExercise(api: AppDataApi, sessionId: string, sessionExerciseId: string): () => void {
  const store = sessionStoreOf(api);
  const doingNow = (session: Session) => currentOf(store, activeOf(session), store.drafts(sessionId)) ?? openEnded(store, session);
  const session = store.session(sessionId);
  const exercise = session.exercises.find((e) => e.id === sessionExerciseId)!;
  const doing = doingNow(session);

  let onward: SessionExercise | null = null;
  if (doing?.id === exercise.id) {
    const active = activeOf(session);
    const drafts = store.drafts(sessionId);
    const turn = turnsOf(active).find((members) => members.includes(doing)) ?? [];
    // What is left of its Superset first: that is still the same turn.
    const others = turn.filter((e) => e !== doing);
    onward = nextWhenPicked(store, others, drafts) ?? neighboursOf(store, active, drafts, doing).next;
  }

  const followsIt = (rest: Rest | null) => {
    const at = rest && followedBy(session, rest);
    return exercise.setLogs.some(({ recordedAt }) => recordedAt === at);
  };
  const [endsRest, dropsCut] = [followsIt(session.rest), followsIt(store.cutShort())];

  const removed = api.removeSessionExercise(exercise.id);
  if (endsRest) api.setRest(sessionId, null);
  if (dropsCut) store.cut(null);
  if (exercise.setLogs.some(({ recordedAt }) => recordedAt === store.begun())) store.begin(null);
  store.renew();
  if (doing?.id === exercise.id) store.pick(onward?.id ?? null);
  else if (doing && doingNow(store.session(sessionId))?.id !== doing.id) store.pick(doing.id);
  store.saved();

  return () => {
    api.restoreSessionExercise(removed);
    if (doing?.id === exercise.id) store.pick(exercise.id);
    store.saved();
  };
}

/** Whether the Session holds nothing worth keeping: no set and no cardio. */
export const nothingLogged = ({ exercises, cardioLogs }: Session): boolean =>
  cardioLogs.length === 0 && exercises.every(({ setLogs }) => setLogs.length === 0);

/**
 * Whether Finish asks first: with sets left or nothing to save, and with an Exercise nobody planned the sets of, which could always
 * have another.
 */
export const finishAsks = (session: Session, left: number): boolean =>
  left > 0 || nothingLogged(session) || activeOf(session).some(({ prescription }) => prescription === null);

/** Whether the Session has nothing done and nothing to do: what was swapped out before a set was logged on it counts as gone. */
export const isBlank = ({ exercises, cardioLogs }: Session): boolean =>
  cardioLogs.length === 0 && exercises.every(({ status, setLogs }) => status === "swapped" && setLogs.length === 0);

/** What a Session with no set to come is told as, wherever it shows. `done` is how many Hard Sets were logged. */
export function endText(session: Session, done: number): string {
  if (isBlank(session)) return "No Exercises yet";
  if (session.exercises.some(({ status }) => status === "skipped")) return "Nothing left to do";
  if (done > 0) return "All sets logged";
  return session.cardioLogs.length > 0 ? "Cardio logged" : "Nothing left to do";
}

/** Adds an Exercise to the Session; with `go` it is the one to do next. */
export function addExercise(api: AppDataApi, sessionId: string, exerciseId: string, { go }: { go: boolean }): void {
  const { id } = api.addSessionExercise(sessionId, exerciseId);
  const store = sessionStoreOf(api);
  if (go) store.pick(id);
  store.saved();
}

/**
 * Takes back the set just logged, with the rest it started: its row is there to log again, with its numbers to be put right. An
 * Exercise skipped since is brought back with it, as there would be no row otherwise.
 */
export function undoSet(api: AppDataApi, sessionId: string, exercise: SessionExercise, log: SessionExercise["setLogs"][number]): void {
  const store = sessionStoreOf(api);
  const unit = api.getWeightUnit() ?? "kg";
  // The rows as they read, so that the set has one also after the app was opened again.
  const { table } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exercise.id] ?? NO_DRAFT, unit);
  api.deleteSetLog(log.id);
  if (exercise.status === "skipped") api.unskipSessionExercise(exercise.id);
  api.setRest(sessionId, null);
  store.setDraft(sessionId, exercise.id, reopened(table, log.id, typedOf(log, unit)));
  store.begin(null);
  store.pick(exercise.id);
  store.saved();
}

/** What a Set Log reads as, typed into its row. */
const typedOf = (log: SessionExercise["setLogs"][number], unit: WeightUnit) => {
  const { setType, rir, side, note } = log;
  const load = log.loadKg === null ? undefined : formatWeight(log.loadKg, unit);
  return { load, amount: amountText(log, unit), setType, rir, side, note: note ?? "" };
};

/**
 * Takes the ✓ of any set back in its table: it is to log again, with its numbers. The rest goes with it only where it followed it.
 * Returns what brings it back as it was, but for the rest.
 */
export function unlogSet(api: AppDataApi, sessionId: string, setLogId: string): () => void {
  const store = sessionStoreOf(api);
  const unit = api.getWeightUnit() ?? "kg";
  const session = api.getSession(sessionId)!;
  const { exercises, rest } = session;
  const exercise = exercises.find((e) => e.setLogs.some((log) => log.id === setLogId))!;
  const log = exercise.setLogs.find(({ id }) => id === setLogId)!;
  const { table } = setRows(exercise, store.past(exercise), store.drafts(sessionId)[exercise.id] ?? NO_DRAFT, unit);
  const deleted = api.deleteSetLog(setLogId);
  if (rest && followedBy(session, rest) === log.recordedAt) api.setRest(sessionId, null);
  store.setDraft(sessionId, exercise.id, reopened(table, setLogId, typedOf(log, unit)));
  store.saved();
  return () => {
    api.restoreSetLog(deleted);
    store.setDraft(sessionId, exercise.id, table);
    store.saved();
  };
}

/** Holds the running rest where it is, or lets a paused one run on; a rest that is over is left alone. */
export function toggleRestPause(api: AppDataApi, sessionId: string, at: number): void {
  const timer = restTimerAt(api.getSession(sessionId)!.rest, at);
  if (!isResting(timer)) return;
  api.setRest(sessionId, storedRest(timer.status === "paused" ? resumeRest(timer, at) : pauseRest(timer, at)));
  sessionStoreOf(api).saved();
}

/** Ends the rest, running or over, without a word: the set after it begins. */
export function endRest(api: AppDataApi, sessionId: string, at = Date.now()): void {
  const store = sessionStoreOf(api);
  const { rest } = api.getSession(sessionId)!;
  const early = rest !== null && isResting(restTimerAt(rest, at));
  if (rest) store.begin(early ? at : rest.endsAt);
  store.cut(early ? rest : null);
  api.setRest(sessionId, null);
  store.saved();
}

/** What a rest gone back to takes where nothing says it. */
const REST_AGAIN_SECONDS = 60;

/**
 * Goes back to resting from the set under way: with what is left of a rest ended early, else for as long as the Exercise done last is
 * rested for.
 */
export function restAgain(api: AppDataApi, sessionId: string, at: number): void {
  const store = sessionStoreOf(api);
  const cut = store.cutShort();
  // All of them, skipped and swapped out too: the Exercise done last may be one, and so may the one that says its Superset's rest.
  const { exercises } = api.getSession(sessionId)!;
  const last = [...exercises].sort((a, b) => lastSetAt(b) - lastSetAt(a))[0];
  const prescribed = last && prescribedRest(exercises, last);
  const seconds = prescribed || api.getDefaultRestSeconds() || REST_AGAIN_SECONDS;
  api.setRest(sessionId, cut && isResting(restTimerAt(cut, at)) ? cut : { startedAt: at, endsAt: at + seconds * 1000, reason: null });
  store.cut(null);
  store.begin(null);
  store.saved();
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
