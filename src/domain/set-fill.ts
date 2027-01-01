import type { LoadType } from "./exercise-enrichment";
import { carryLoad, changeLoad, isHardSet, setPrefill, type LoadDone, type StoredSet } from "./progression";
import type { SetLogInput, Side } from "./set-log";
import type { Measure } from "./set-prescription";
import type { Kg } from "./units";

/** A Set Log of this Session, as it reads. */
export type SessionSet = Pick<SetLogInput, "setType"> & StoredSet & { side: Side | null; recordedAt: number };

/** The load a set without history was filled with from the Hard Set just logged, so that a change of it can be told. */
export interface StartingLoad {
  loadKg: Kg | null;
}

/** A set of a Session Exercise's table: its Set Type and side, and its Set Log once it has one. */
export interface TableSet {
  setType: SetLogInput["setType"];
  side: Side | null;
  log: SessionSet | null;
  /**
   * What the set started from when it was logged; null for nothing to change. Left out where nobody saw it being logged, and
   * then it is read from the Set Logs recorded before.
   */
  startingLoad?: StartingLoad | null | undefined;
}

export interface SetFill<P> {
  /** Last time's Hard Set at the set's position among Hard Sets, of its side for a unilateral Exercise; none for a warm-up. */
  previous: P | undefined;
  /** What the set starts from while still to log. */
  prefill: StoredSet | null;
  /** To keep with the Set Log it becomes. */
  startingLoad: StartingLoad | null;
}

/** The Hard Set just logged, on `side` when one was: what a set with nothing else to start from repeats. */
function justLogged(logs: readonly SessionSet[], side: Side | null): SessionSet | null {
  // By the time each was recorded: the table's order, which `logs` is in, is not the order of logging.
  const hard = logs.filter(isHardSet).sort((a, b) => a.recordedAt - b.recordedAt);
  return hard.findLast((l) => l.side === side) ?? hard.at(-1) ?? null;
}

/** A drop set is lighter by what it is, and says nothing of the sets after it. */
const saysLoad = (set: Pick<SetLogInput, "setType">) => isHardSet(set) && set.setType !== "drop";

const startingLoadOf = (source: SessionSet | null): StartingLoad | null => (source && saysLoad(source) ? { loadKg: source.loadKg } : null);

/**
 * What each set of a Session Exercise's table starts from, in the table's order. A set still to log takes last time's set at
 * its position, else the Hard Set just logged; a load changed in a set before it is changed in a set filled from history too,
 * where it was the same.
 */
export function fillSets<P extends StoredSet & { loadType: LoadType; side: Side | null }>(
  sets: readonly TableSet[],
  {
    lastTime,
    logs,
    loadType,
    measure,
    unilateral,
  }: { lastTime: readonly P[]; logs: readonly SessionSet[]; loadType: LoadType; measure: Measure; unilateral: boolean },
): SetFill<P>[] {
  const done: LoadDone[] = [];
  return sets.map(({ setType, side, log, startingLoad }, index) => {
    // Each side of a unilateral Exercise has its own positions; a set from before sides were recorded stands for both.
    const onSide = (s: { side: Side | null }) => !unilateral || s.side === null || s.side === side;
    const position = sets.slice(0, index).filter((s) => isHardSet(s) && onSide(s)).length;
    const previous = isHardSet({ setType }) ? lastTime.filter(onSide)[position] : undefined;
    const fromHistory = setPrefill({ previous: previous ?? null, justLogged: null, loadType, measure });

    if (log) {
      if (saysLoad(log)) {
        if (fromHistory) done.push({ prefilledKg: fromHistory.loadKg, loadKg: log.loadKg });
        else {
          const earlier = logs.filter((l) => l.recordedAt < log.recordedAt);
          const start = startingLoad === undefined ? startingLoadOf(justLogged(earlier, log.side)) : startingLoad;
          if (start && start.loadKg !== log.loadKg) changeLoad(done, start.loadKg, log.loadKg);
        }
      }
      return { previous, prefill: null, startingLoad: null };
    }

    const source = justLogged(logs, side);
    // The set just logged is done with the load it was done with, so only history has one to change.
    const prefill = carryLoad(fromHistory, done) ?? setPrefill({ previous: null, justLogged: source, loadType, measure });
    return { previous, prefill, startingLoad: fromHistory ? null : startingLoadOf(source) };
  });
}
