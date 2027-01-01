import { useMemo, useSyncExternalStore } from "react";
import type { AppDataApi } from "../../data/api";
import type { SessionExercise, SetLogEntry } from "../../data/sessions";
import { helperTarget } from "../../domain/helper-target";
import { platesApply } from "../../domain/plates";
import { isHardSet } from "../../domain/progression";
import { isResting, restTimerAt, type Rest } from "../../domain/rest-timer";
import { restSource } from "../../domain/superset";
import type { WeightUnit } from "../../domain/units";
import { probablyDoneSeconds } from "../../domain/session-length";
import { warmUpSets, warmUpsLeft } from "../../domain/warm-up";
import { useAppData } from "../AppDataProvider";
import { exerciseNameOf } from "../sessionFormat";
import { editedSetLog } from "../SetLogForm";
import { sessionStoreOf, type SetLogChanges } from "./sessionStore";
import * as steps from "./sessionSteps";
import type { ExerciseSetsRead, NextSet } from "./sessionSteps";
import {
  addRow,
  addWarmUps,
  hasWarmUpToDo,
  movedSets,
  setRows,
  setsExpected,
  typeInto,
  warmUpsToDo,
  withoutWarmUps,
  type ExerciseDraft,
  type LoggedRow,
  type OpenRow,
  type RowDraft,
} from "./setRows";

export { comparisonTexts, previousCell, previousText, type LoggedRow, type OpenRow, type RowDraft } from "./setRows";
export {
  endText,
  isBlank,
  isHardRow,
  liveRecords,
  placeOf,
  supersetOf,
  type ExerciseSetsRead,
  type GuidedSets,
  type NextSet,
  type SupersetMemberRead,
} from "./sessionSteps";
export type { Past, SetLogChanges } from "./sessionStore";

type SetLog = SessionExercise["setLogs"][number];

const isOpen = (row: LoggedRow | OpenRow): row is OpenRow => row.kind === "open";

/**
 * The live Session `id`: what it reads as, and everything that can be done to it, wherever that is done: the player, the whole plan, the
 * notification or a screen over them. Each act is whole. It saves an edit that was not completed, keeps the rows where they are, writes,
 * works out the rest and what comes next, and tells every reader. No caller has to do one thing before another.
 */
export function liveSessionOf(api: AppDataApi, id: string) {
  const store = sessionStoreOf(api);
  const unit = (): WeightUnit => api.getWeightUnit() ?? "kg";
  const session = () => store.session(id);
  const drafts = () => store.drafts(id);
  const active = () => steps.activeOf(session());
  const setTable = ({ exercise }: ExerciseSetsRead, table: ExerciseDraft) => store.setDraft(id, exercise.id, table);

  /** Saves the edits of logged sets that can be, as the next change is built from what was saved. */
  const commitEdits = (at = Date.now()) => {
    for (const [setLogId, entry] of store.takeHeld()) steps.updateSet(api, id, setLogId, entry, at);
  };

  /** What asking whether the set to do is done goes by, as things stood at `at`. */
  const doneHintOf = ({ exercise, row }: NextSet, begunAt: number | null, at: number) => {
    /** That time counts no earlier than this: since when its Exercise has been the one to do. */
    const countsFrom = store.onShowSince(exercise.id);
    const seconds = probablyDoneSeconds(exercise.prescription, row.entry);
    return {
      countsFrom,
      /** How long the set to do is under way before it is probably done. */
      afterSeconds:
        begunAt === null ? seconds : store.doneAfter({ exerciseId: exercise.id, since: Math.max(begunAt, countsFrom) }, seconds, at),
    };
  };

  /**
   * Where the Session stands. An Exercise nobody planned the sets of goes on for as long as the user likes, and is offered when nothing
   * else is left; with `planned`, for the whole plan, it is not.
   */
  const read = ({ planned = false, at = Date.now() }: { planned?: boolean; at?: number } = {}) => {
    const now = session();
    const view = steps.sessionView(store, now, drafts(), unit(), { planned });
    const begunAt = steps.setBegunAt(store, now);
    // The whole plan offers no set of an Exercise nobody planned, so it does not say which one is on show.
    const doneHint = planned || !view.next ? null : doneHintOf(view.next, begunAt, at);
    return {
      ...view,
      doneHint,
      /**
       * When the set under way is probably done and was not logged; null for one without a clock. While a rest runs it is yet to
       * come, and a paused one has no set under way.
       */
      probablyDoneAt:
        doneHint && begunAt !== null && now.rest?.pausedAt === undefined
          ? Math.max(begunAt, doneHint.countsFrom) + doneHint.afterSeconds * 1000
          : null,
      session: now,
      unit: unit(),
      active: steps.activeOf(now),
      bodyWeightKg: store.bodyWeightKg(now),
      length: steps.sessionLengthOf(api, now, view.sets),
      nothingLogged: steps.nothingLogged(now),
      /** The Exercise removed last, while that can be taken back. */
      removal: store.removal()?.sessionId === id ? store.removal() : null,
      /** Whether Finish asks first. */
      finishAsks: steps.finishAsks(now, view.left),
      /** The moment the set under way was begun; null where nothing says it. */
      begunAt,
      /** The sets logged so far beside last time's. */
      compared: steps.comparedSetsOf(view.counted),
    };
  };

  /** What is around the set to do: the Exercises to turn to and the set just done. `running` says whether the rest still runs. */
  const around = ({ next, left }: { next: NextSet | null; left: number }, running: boolean) => {
    const now = session();
    const doing = active();
    const beyond = next !== null && steps.isBeyond(store, next);
    const neighbours = next ? steps.neighboursOf(store, doing, drafts(), next.exercise) : { previous: null, next: null };
    const justDone = steps.setsJustDone(store, now, drafts(), unit(), running);
    const doneLast = justDone[0]?.of.exercise ?? null;
    const comes = next && steps.comesAfter(doing, doneLast ?? undefined, next.exercise, beyond);
    return {
      // From a set beyond the plan it goes on to what is left to do, wherever that stands, and not to more of the same.
      neighbours: next && beyond ? { ...neighbours, next: steps.onwardOf(store, doing, drafts(), next.exercise) } : neighbours,
      /** What going on would leave out. */
      leftOut: next ? steps.leftOf(store, doing, drafts(), next.exercise) : [],
      /** The set just done, with those of its round. */
      justDone: justDone.map(({ of, row, closing }) => ({
        exercise: of.exercise,
        row,
        /** The set the rest follows, which alone is taken back with it. */
        closing,
        guided: of.exercise.id === doneLast?.id ? steps.guidedSets(store, of, row, unit()) : null,
        follow: (guided: steps.GuidedSets) => steps.followGuidance(store, id, of, guided),
      })),
      doneLast,
      comes,
      /** The Exercise done last, where the Session would go on to something else and one more of it can be done. */
      more: doneLast?.status === "active" && (comes === null || comes === "another") ? doneLast : null,
      // A set added beyond the plan is no reason to go on.
      nothingPlanned: left === (beyond && next.row.extra ? 1 : 0),
    };
  };

  return {
    id,
    subscribe: store.subscribe,
    /** Changes with everything that can change what the live Session reads as. */
    revision: store.revision,

    read,
    around,
    /** The Superset the set to do is in, with what follows that set; null where its Exercise is done by itself. */
    superset: ({ exercises }: { exercises: readonly ExerciseSetsRead[] }, next: NextSet) =>
      steps.supersetOnShow(store, active(), drafts(), exercises, next),
    /** What the set to do can be helped with: plates on a bar the Gym Profile has, warm-ups of an external weight before a first Hard Set. */
    helpers({ exercise, table, rows }: ExerciseSetsRead) {
      const profile = store.profile();
      const past = store.past(exercise);
      const { details } = past;
      // Toward the load of the next set, as its field reads; while it is blank, the Set Prescription's target.
      const next = rows.find(isOpen) ?? setRows(exercise, past, addRow(table, exercise), unit()).rows.findLast(isOpen);
      const target = helperTarget(next?.load ?? "", unit(), exercise.prescription?.loadKg ?? null);
      const warming = hasWarmUpToDo(table);
      return {
        profile,
        toward: target,
        hasPlates: profile !== null && details !== null && platesApply(profile, details),
        canWarmUp: profile !== null && exercise.loadType === "external" && !exercise.setLogs.some(isHardSet),
        /** Whether the user is being led through them. */
        warming,
        /** The warm-ups still to do, worked out when they are looked at. */
        warmUps: () => {
          if (!profile || !details) return [];
          if (warming) return warmUpsToDo(rows);
          return target.kind === "load" ? warmUpsLeft(warmUpSets(profile, details, target, unit()), exercise.setLogs) : [];
        },
      };
    },

    /** What history says of an Exercise of the Session. */
    past: store.past,
    /** What a step of the load goes by. */
    loadSteps: (exercise: SessionExercise) => ({ profile: store.profile(), exercise: store.past(exercise).details }),
    /** Whether the Exercise's Set Prescription says the rest, by its place in its Superset. */
    restsAfter: (exercise: SessionExercise) => restSource(session().exercises, exercise.id).id === exercise.id,
    /** The Hard Sets done of an Exercise, and those left. */
    progressOf: ({ exercise, rows, table }: ExerciseSetsRead) =>
      steps.hardSetsOf(exercise, rows, setsExpected(exercise, store.past(exercise), table)),
    /** The rest due after `row`, were it done as it reads; none within a round of a Superset. */
    restAfter({ exercise, row }: NextSet) {
      const set = { ...row.entry, side: row.side };
      return steps.roundOver(store, session().exercises, drafts(), exercise.id, set)
        ? steps.restDue(api, session().exercises, exercise, set, row.previous ?? null)
        : { seconds: 0, reason: null };
    },

    // The sets still to log.

    /** Types into a set still to log. */
    type: (of: ExerciseSetsRead, row: OpenRow, changes: RowDraft) => setTable(of, typeInto(of.table, row.key, changes)),
    /**
     * Logs a set still to log, as it reads or with the `entry` given. `resting` says whether a rest followed it, and `undo` takes it back
     * with that rest.
     */
    log({ exercise, table }: ExerciseSetsRead, row: OpenRow, at: number, entry: SetLogEntry = row.entry) {
      commitEdits(at);
      const logId = steps.logRow(api, id, { exerciseId: exercise.id, table, row, entry }, at);
      const after = session().exercises.find((e) => e.id === exercise.id)!;
      const log = after.setLogs.find((saved) => saved.id === logId)!;
      return { resting: isResting(restTimerAt(session().rest, at)), undo: () => steps.undoSet(api, id, after, log) };
    },
    /** Logs a set whose row is no longer known, beside the others of its Exercise. */
    logBeside: (exerciseId: string, entry: SetLogEntry, at: number) => steps.logSet(api, id, exerciseId, entry, at),
    /** Gives an Exercise one set more, after those it has. */
    addSet: (of: ExerciseSetsRead) => setTable(of, addRow(of.table, of.exercise)),
    /** Makes one more set of an Exercise that is done the one to do next. The rest runs on. */
    anotherSet: (exercise: SessionExercise) => steps.anotherSet(api, id, exercise),
    /** Takes a set still to log away. */
    removeSet: ({ exercise, table }: ExerciseSetsRead, row: OpenRow) => steps.removeSet(api, id, exercise, table, row),
    /** Leads the user through `warmUps` before the first set still to log. */
    warmUp: (of: ExerciseSetsRead, warmUps: Parameters<typeof addWarmUps>[2]) => setTable(of, addWarmUps(of.table, of.exercise, warmUps)),
    skipWarmUps: (of: ExerciseSetsRead) => setTable(of, withoutWarmUps(of.table)),

    // The sets logged.

    /** What a logged set reads as while it is edited, and why that cannot be saved. */
    editOf: ({ exercise }: ExerciseSetsRead, log: SetLog) => {
      const typed = store.editOf(log.id);
      return {
        typed,
        ...editedSetLog({ name: "", loadType: exercise.loadType, unit: unit(), unilateral: exercise.unilateral, initial: log, typed }),
      };
    },
    /** Types over a logged set. What then reads as a set is saved once the edit is completed, or with `now` at once. */
    edit(of: ExerciseSetsRead, log: SetLog, changes: SetLogChanges, { now = null }: { now?: number | null } = {}) {
      const { exercise } = of;
      const typed: SetLogChanges = { ...store.editOf(log.id), ...changes };
      const reads = editedSetLog({
        name: "",
        loadType: exercise.loadType,
        unit: unit(),
        unilateral: exercise.unilateral,
        initial: log,
        typed,
      });
      const entry = reads.problems.length > 0 ? null : typed.note === undefined ? reads.entry : { ...reads.entry, note: typed.note };
      // The rows as they read now are kept before the Set Log changes, so that none moves with it.
      setTable(of, of.table);
      store.edit(log.id, typed, now === null ? entry : null);
      if (now !== null && entry) steps.updateSet(api, id, log.id, entry, now);
    },
    commitEdits,
    /** Completes the edits of logged sets: what can be saved is, and what cannot is forgotten; of the Set Log `logId`, or of all. */
    leaveEdits(logId?: string) {
      commitEdits();
      store.forgetEdits(logId);
    },
    /** Notes how hard a logged set was; its running rest follows. */
    noteRir: (log: SetLog, rir: number | null, at: number) => steps.noteRir(api, id, log, rir, at),
    /** Puts right how much a logged set counted. What cannot be saved changes nothing. */
    noteAmount: (exercise: SessionExercise, log: SetLog, amount: number, at: number) =>
      steps.noteAmount(api, id, exercise, log, amount, at),
    /** Deletes a logged set; returns what restores it. */
    deleteSet(of: ExerciseSetsRead, logId: string) {
      setTable(of, of.table);
      const deleted = api.deleteSetLog(logId);
      store.saved();
      return () => {
        api.restoreSetLog(deleted);
        store.saved();
      };
    },
    /** Takes the ✓ of any logged set back: it is to log again, with its numbers. Returns what brings it back. */
    unlog(logId: string) {
      commitEdits();
      store.forgetEdits();
      return steps.unlogSet(api, id, logId);
    },
    /** Takes the set just logged back, with the rest it started. */
    undoSet: (exercise: SessionExercise, log: SetLog) => steps.undoSet(api, id, exercise, log),
    /** Saves where a table shows its Set Logs, where that is not where they were. */
    keepPlaces({ rows }: Pick<ExerciseSetsRead, "rows">) {
      const moved = movedSets(rows);
      if (moved.length === 0) return;
      api.placeSetLogs(moved);
      store.saved();
    },

    // The rest.

    pauseOrResumeRest: (at: number) => steps.toggleRestPause(api, id, at),
    /** Ends the rest, running or over: the set after it begins. */
    endRest: (at: number) => steps.endRest(api, id, at),
    /** Goes back to resting from the set under way. */
    restAgain: (at: number) => steps.restAgain(api, id, at),
    /** Has the rest be as it is known to be elsewhere. */
    setRest(rest: Rest) {
      api.setRest(id, rest);
      store.saved();
    },

    // The Exercises.

    /** Makes an Exercise the one to do next. */
    turnTo: (exerciseId: string) => store.pick(exerciseId),
    /** Goes on from an Exercise whose planned sets are done: what was added to it is no longer to do. */
    goOn: (from: SessionExercise, to: SessionExercise) => steps.goOn(api, id, from, to),
    /**
     * Leaves out what Exercises still have to do. With `go` they are gone on from, to the rest of their Superset or else to what comes
     * after; without it the Session keeps its order, so that one brought back is the one to do again. Returns what has them to do again,
     * from the first of them on.
     */
    skip(exercises: readonly SessionExercise[], { go }: { go: boolean }) {
      const skipped = exercises.map((e) => e.id);
      // The one being done, which in a Superset need not be the first left out.
      const doing = read().next?.exercise.id;
      let onward: SessionExercise | null = null;
      if (go) {
        const { leftOut, neighbours } = around(read(), false);
        const alone = leftOut.some((e) => !skipped.includes(e.id));
        onward = alone ? null : neighbours.next;
      }
      const takeBack = steps.skipExercises(api, id, exercises);
      if (go) store.pick(onward && onward.id);
      store.saved();
      return () => {
        takeBack();
        steps.bringBack(api, id, skipped);
        if (doing !== undefined && skipped.includes(doing)) store.pick(doing);
      };
    },
    /** Has a skipped Exercise to do again, in its place. One the user turned to stays the one to do. */
    bringBack(exerciseId: string) {
      api.unskipSessionExercise(exerciseId);
      store.saved();
    },
    /**
     * Takes an Exercise out of this Session, done or not, with its Set Logs; the Workout Template keeps it. Returns what puts it
     * back, which `read` offers too, for a moment.
     */
    remove(exercise: SessionExercise) {
      commitEdits();
      store.forgetEdits();
      const restore = steps.removeExercise(api, id, exercise.id);
      const undo = () => {
        store.offerRemoval(null);
        restore();
      };
      store.offerRemoval({ sessionId: id, message: `Removed ${exerciseNameOf(exercise)}`, undo });
      return undo;
    },
    addExercise: (exerciseId: string, options: { go: boolean }) => steps.addExercise(api, id, exerciseId, options),
    swap: (sessionExerciseId: string, exerciseId: string, options: { updateWorkoutTemplate: boolean }) =>
      steps.swapExercise(api, id, sessionExerciseId, exerciseId, options),
    reorder: (orderedIds: string[]) => {
      api.reorderSessionExercises(id, orderedIds);
      store.saved();
    },
    /** Has `other` done back to back with `exercise`, or with none those of its Superset one after the other again. */
    changeSuperset: (exercise: SessionExercise, other: SessionExercise | null) => steps.changeSuperset(api, id, exercise, other),

    // The Session.

    setMinutes: (minutes: number | null) => {
      api.setSessionMinutes(id, minutes);
      store.saved();
    },
    /** Reads what is saved again: something of it changed on a screen of its own. */
    refresh: store.saved,
    /** Reads history again too, telling nobody: for a screen as it opens. */
    reread: store.reread,
    /** Ends the Session, once however often it is asked; false when it was over already. */
    finish(): boolean {
      if (api.getSession(id)?.endedAt !== null) return false;
      commitEdits();
      api.finishSession(id);
      store.closed();
      return true;
    },
    discard() {
      api.discardSession(id);
      store.closed();
    },
  };
}

export type LiveSession = ReturnType<typeof liveSessionOf>;

/** The id of the unfinished Session, if there is one, as it starts and ends. */
export function useLiveSessionId(): string | undefined {
  const api = useAppData();
  return useSyncExternalStore(sessionStoreOf(api).observe, () => api.getUnfinishedSession()?.id);
}

/** The live Session `id`, for a screen that is drawn again whenever it changes. */
export function useLiveSession(id: string): LiveSession {
  const api = useAppData();
  const live = useMemo(() => liveSessionOf(api, id), [api, id]);
  useSyncExternalStore(live.subscribe, live.revision);
  return live;
}
