import { describe, expect, it } from "vitest";
import { fillSets, type SessionSet, type TableSet } from "./set-fill";
import type { Side } from "./set-log";
import { kg } from "./units";

const at = (loadKg: number | null) => (loadKg === null ? null : kg(loadKg));
const last = (loadKg: number | null, side: Side | null = null) =>
  ({ loadType: "external", measure: "reps", amount: 8, loadKg: at(loadKg), side }) as const;
const log = (
  loadKg: number | null,
  recordedAt: number,
  side: Side | null = null,
  setType: SessionSet["setType"] = "working",
): SessionSet => ({ setType, measure: "reps", amount: 8, loadKg: at(loadKg), side, recordedAt });
const logged = (set: SessionSet, startingLoad?: number | null): TableSet => ({
  setType: set.setType,
  side: set.side,
  log: set,
  ...(startingLoad !== undefined && { startingLoad: { loadKg: at(startingLoad) } }),
});
const open = (side: Side | null = null, setType: TableSet["setType"] = "working"): TableSet => ({ setType, side, log: null });

/** The loads the sets still to log start from, of a table that is `sets`. */
const fill = (sets: TableSet[], lastTime: ReturnType<typeof last>[], unilateral = true) =>
  fillSets(sets, {
    lastTime,
    logs: sets.flatMap((s) => s.log ?? []),
    loadType: "external",
    measure: "reps",
    unilateral,
  }).flatMap((filled, i) => (sets[i].log ? [] : [filled.prefill && filled.prefill.loadKg]));

const leftOnly = [last(60, "left"), last(60, "left"), last(60, "left")];

describe("what the sets of a table start from", () => {
  const first = logged(log(60, 1, "left"));

  // Nobody saw these being logged, as after the app was opened again: what they started from is read from the Set Logs.
  it("carries a load changed in a set without history to sets filled from history", () => {
    expect(fill([first, logged(log(65, 2, "right")), open("left"), open("right")], leftOnly)).toEqual([65, 65]);
  });

  it("carries nothing from a set logged with the load it started with", () => {
    expect(fill([logged(log(65, 1, "left")), logged(log(65, 2, "right")), logged(log(60, 3, "left")), open("left")], leftOnly)).toEqual([
      60,
    ]);
  });

  it("goes by what the set was seen to start from, whatever an earlier Set Log reads now", () => {
    // The first set, filled with 60, was edited to 65 after the second was logged with the 60 it started from.
    expect(fill([logged(log(65, 1, "left")), logged(log(60, 2, "right"), 60), open("left")], leftOnly)).toEqual([65]);
  });

  it("carries a load added to a set that had none", () => {
    const sets = [logged(log(null, 1, "left")), logged(log(5, 2, "right")), open("left")];
    expect(fill(sets, [last(null, "left"), last(null, "left")])).toEqual([5]);
  });

  it("carries from a set whose entry of last time counts something else", () => {
    const seconds = { ...last(60), measure: "seconds" } as unknown as ReturnType<typeof last>;
    expect(fill([logged(log(60, 2)), logged(log(65, 3), 60), open()], [last(60), seconds, last(60)], false)).toEqual([65]);
  });

  it("leaves sets planned with another load as they are", () => {
    expect(fill([logged(log(65, 2, "right"), 60), open("left"), open("left")], [last(50, "left"), last(60, "left")])).toEqual([50, 65]);
  });

  it("carries nothing from a warm-up or a drop set, nor from a set filled from a drop set", () => {
    const warmUp = logged(log(30, 2, "right", "warm-up"), 60);
    const drop = logged(log(45, 3, "right", "drop"), 60);
    const afterDrop = logged(log(60, 4, "right"));
    expect(fill([first, warmUp, drop, afterDrop, open("left")], leftOnly)).toEqual([60]);
  });

  it("starts a set without history from the set just logged, with the load it was done with", () => {
    expect(fill([logged(log(65, 1, "left")), open("right")], leftOnly)).toEqual([65]);
  });
});
