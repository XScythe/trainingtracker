import { describe, expect, it } from "vitest";
import { SIDES, type SetType, type Side } from "./set-log";
import {
  doneThisRound,
  endsRound,
  roundClosedBy,
  roundSets,
  setsToDo,
  expectedExercise,
  openSets,
  type RoundMember,
  type SequencedExercise,
} from "./set-sequence";

/** An Exercise of a Session with a Set Prescription of `sets`; `sets: null` for one added freestyle. */
const exercise = (
  id: string,
  { sets = 3, superset = null, unilateral = false }: { sets?: number | null; superset?: string | null; unilateral?: boolean } = {},
): SequencedExercise => ({ id, supersetId: superset, unilateral, prescription: sets === null ? null : { sets }, setLogs: [] });

/** Records sets in the order given, e.g. "A", "A:warm-up", "A:left", on a clock that moves on with each. */
const after = (exercises: SequencedExercise[], ...logged: string[]): SequencedExercise[] =>
  logged.reduce((all, entry, at) => {
    const [id, ...marks] = entry.split(":");
    const side: Side | null = SIDES.find((s) => marks.includes(s)) ?? null;
    const setType = (marks.find((m) => m !== "left" && m !== "right") ?? "working") as SetType;
    return all.map((e) => (e.id === id ? { ...e, setLogs: [...e.setLogs, { setType, side, recordedAt: at }] } : e));
  }, exercises);

describe("the sides of a unilateral Exercise's sets still to log", () => {
  /** Set Logs as a set table lists them, which is not the order they were recorded in. */
  const listed = (...logs: [side: Side, recordedAt: number][]): SequencedExercise => ({
    ...exercise("A", { unilateral: true }),
    setLogs: logs.map(([side, recordedAt]) => ({ setType: "working", side, recordedAt })),
  });

  it.each([
    {
      listedAs: "the latest first",
      logs: [
        ["right", 2],
        ["left", 1],
      ] as const,
      starts: "left",
    },
    {
      listedAs: "the latest last",
      logs: [
        ["left", 1],
        ["right", 2],
      ] as const,
      starts: "left",
    },
    {
      listedAs: "the latest in the middle",
      logs: [
        ["right", 1],
        ["left", 3],
        ["right", 2],
      ] as const,
      starts: "right",
    },
    {
      listedAs: "two of the same millisecond, the later listed counting",
      logs: [
        ["left", 1],
        ["right", 1],
      ] as const,
      starts: "left",
    },
  ])("start after the side recorded last, with $listedAs", ({ logs, starts }) => {
    expect(openSets(listed(...logs.map((log) => [...log] as [Side, number])), 0)[0]).toBe(starts);
  });
});

const next = (exercises: SequencedExercise[], lastTime: Record<string, number> = {}) =>
  expectedExercise(exercises, ({ id }) => lastTime[id] ?? 0)?.id ?? null;
/** What is expected before each set, when every set is recorded where it is expected. */
const walk = (exercises: SequencedExercise[], sideOf: (id: string, done: number) => string = (id) => id) => {
  const logged: string[] = [];
  const order: string[] = [];
  for (let id = next(exercises); id !== null && order.length < 50; id = next(after(exercises, ...logged))) {
    logged.push(sideOf(id, order.filter((o) => o === id).length));
    order.push(id);
  }
  return order.join("");
};

describe("the Exercise the next set of a Session is expected on", () => {
  it("runs a single Exercise's Set Prescription, then the next Exercise's, then expects nothing", () => {
    expect(walk([exercise("A"), exercise("B", { sets: 2 })])).toBe("AAABB");
  });

  it("goes round a Superset's members, from the last back to the first", () => {
    expect(
      walk([exercise("A", { superset: "s" }), exercise("B", { superset: "s" }), exercise("C", { superset: "s" }), exercise("D")]),
    ).toBe("ABCABCABCDDD");
  });

  it("goes on with the members that have sets left when the prescriptions differ", () => {
    expect(walk([exercise("A", { superset: "s", sets: 4 }), exercise("B", { superset: "s", sets: 2 })])).toBe("ABABAA");
  });

  it("does both sides of a unilateral Exercise's set before moving on, alone and in a Superset", () => {
    const sides = (id: string, done: number) => (id === "A" ? `A:${done % 2 === 0 ? "left" : "right"}` : id);
    expect(walk([exercise("A", { sets: 2, unilateral: true }), exercise("B", { sets: 1 })], sides)).toBe("AAAAB");
    expect(walk([exercise("A", { sets: 2, superset: "s", unilateral: true }), exercise("B", { sets: 2, superset: "s" })], sides)).toBe(
      "AABAAB",
    );
  });

  it("carries on a partly done Superset where it stopped", () => {
    const superset = [exercise("A", { superset: "s" }), exercise("B", { superset: "s" })];
    expect(next(after(superset, "A"))).toBe("B");
    expect(next(after(superset, "A", "B", "A"))).toBe("B");
    expect(next(after(superset, "A", "B"))).toBe("A");
    expect(next(after(superset, "B"))).toBe("A");
  });

  it("keeps a Superset alternating after a member is swapped in with none of its sets done", () => {
    // B has done two rounds; C has just taken the other member's place.
    const [c, b] = [exercise("C", { superset: "s" }), exercise("B", { superset: "s" })];
    const swapped = after([c, b], "B", "B");
    expect(next(swapped)).toBe("C");
    expect(next(after([c, b], "B", "B", "C"))).toBe("B");
    expect(next(after([c, b], "B", "B", "C", "B"))).toBe("C");
  });

  it("goes round from the last Hard Set, whatever warm-up was logged since", () => {
    const superset = [
      exercise("A", { superset: "s", unilateral: true }),
      exercise("B", { superset: "s" }),
      exercise("C", { superset: "s" }),
    ];
    expect(next(after(superset, "A:left", "A:right", "B", "A:warm-up:left"))).toBe("C");
    expect(next(after(superset, "A:left", "C:warm-up"))).toBe("A");
  });

  it("stays with an Exercise started out of order until it is done, then goes back to the first left", () => {
    const three = [exercise("A"), exercise("B", { sets: 2 }), exercise("C")];
    expect(next(after(three, "B"))).toBe("B");
    expect(next(after(three, "B", "B"))).toBe("A");
    expect(next(after(three, "A", "C"))).toBe("C");
  });

  it("does not move on for an extra set on a finished Exercise", () => {
    const two = [exercise("A", { sets: 1 }), exercise("B"), exercise("C")];
    expect(next(after(two, "A", "B", "A"))).toBe("B");
  });

  it("counts Hard Sets only: warm-ups do not use up a prescription or a Superset round", () => {
    expect(next(after([exercise("A", { sets: 1 }), exercise("B")], "A:warm-up", "A:warm-up"))).toBe("A");
    expect(next(after([exercise("A", { sets: 1 }), exercise("B")], "B:warm-up"))).toBe("B");
    expect(next(after([exercise("A", { superset: "s" }), exercise("B", { superset: "s" })], "B:warm-up"))).toBe("A");
    expect(next(after([exercise("A", { sets: 1 }), exercise("B")], "A:drop"))).toBe("B");
    expect(next(after([exercise("A", { sets: 1 }), exercise("B")], "A:failure"))).toBe("B");
  });

  it("counts a unilateral Exercise's Set Logs from before sides were recorded as a set each", () => {
    expect(next(after([exercise("A", { sets: 2, unilateral: true }), exercise("B")], "A", "A"))).toBe("B");
  });

  it("goes on from an Exercise added freestyle after as many Hard Sets as last time", () => {
    const freestyle = [exercise("A", { sets: null }), exercise("B", { sets: null })];
    const lastTime = { A: 2, B: 1 };
    expect(next(after(freestyle, "A:warm-up", "A"), lastTime)).toBe("A");
    expect(next(after(freestyle, "A", "A"), lastTime)).toBe("B");
    expect(next(after(freestyle, "A", "A", "B"), lastTime)).toBeNull();
  });

  it("does the other side of a freestyle unilateral set, however many sides last time had", () => {
    const freestyle = [exercise("A", { sets: null, unilateral: true }), exercise("B")];
    expect(next(after(freestyle, "A:left"), { A: 1 })).toBe("A");
    expect(next(after(freestyle, "A:left", "A:right"), { A: 1 })).toBe("B");
  });

  it("stays on an Exercise added freestyle with no last time, which has no number of sets to finish", () => {
    expect(next(after([exercise("A", { sets: null }), exercise("B", { sets: null })], "B", "B"))).toBe("B");
  });

  it("expects nothing when there is no Exercise, or every prescription is done", () => {
    expect(next([])).toBeNull();
    expect(next(after([exercise("A", { sets: 1 })], "A"))).toBeNull();
  });
});

describe("the sets a Session Exercise still has to log", () => {
  const open = (e: SequencedExercise, { lastTime = 0, logged = [] as string[] } = {}) => openSets(after([e], ...logged)[0], lastTime);

  it("is what the Set Prescription leaves, which warm-ups do not use up", () => {
    expect(open(exercise("A"))).toEqual([null, null, null]);
    expect(open(exercise("A"), { logged: ["A:warm-up", "A", "A:failure"] })).toEqual([null]);
    expect(open(exercise("A", { sets: 1 }), { logged: ["A", "A"] })).toEqual([]);
  });

  it("is, without a Set Prescription, as many as last time, and never none", () => {
    const free = exercise("A", { sets: null });
    expect(open(free)).toEqual([null]);
    expect(open(free, { lastTime: 3 })).toEqual([null, null, null]);
    expect(open(free, { lastTime: 3, logged: ["A:warm-up", "A"] })).toEqual([null, null]);
    expect(open(free, { lastTime: 1, logged: ["A", "A"] })).toEqual([null]);
  });

  it("is both sides of each set of a unilateral Exercise, taking turns from the side after the one just done", () => {
    const one = exercise("A", { sets: 2, unilateral: true });
    expect(open(one)).toEqual(["left", "right", "left", "right"]);
    expect(open(one, { logged: ["A:left"] })).toEqual(["right", "left", "right"]);
    expect(open(one, { logged: ["A:right"] })).toEqual(["left", "right", "left"]);
    expect(open(one, { logged: ["A:left", "A:left"] })).toEqual(["right", "right"]);
    // A set from before sides were recorded counts for both.
    expect(open(one, { logged: ["A"] })).toEqual(["left", "right"]);
    expect(open(one, { logged: ["A:left", "A:right", "A:left", "A:right"] })).toEqual([]);
  });

  it("takes turns without a Set Prescription too", () => {
    expect(open(exercise("A", { sets: null, unilateral: true }), { lastTime: 2, logged: ["A:left"] })).toEqual(["right"]);
  });
});

describe("the end of a Superset round", () => {
  type Spec = "W" | "L" | "R" | "U" | "u";
  /** "U" a working set without a side, "L" and "R" one of a side, "W" on a warm-up. */
  const set = (spec: Spec) => ({
    setType: spec === "u" ? ("warm-up" as const) : ("working" as const),
    side: spec === "L" ? ("left" as const) : spec === "R" ? ("right" as const) : null,
  });
  const member = (id: string, logged: Spec[], open: Spec[]): RoundMember => ({ id, logged: logged.map(set), open: open.map(set) });

  it("is any set of an Exercise in no Superset, the first side too", () => {
    expect(endsRound([member("a", [], ["L", "R"])], "a", set("L"))).toBe(true);
  });

  it("is not reached while another member, or the other side, is behind", () => {
    const behind = [member("a", [], ["U", "U"]), member("b", [], ["U"])];
    expect(endsRound(behind, "a", set("U"))).toBe(false);
    expect(endsRound([member("a", ["U"], []), member("b", [], ["U"])], "b", set("U"))).toBe(true);
    expect(endsRound([member("a", ["U"], []), member("b", [], ["L", "R"])], "b", set("L"))).toBe(false);
    expect(endsRound([member("a", ["U"], []), member("b", ["L"], ["R"])], "b", set("R"))).toBe(true);
  });

  it("does not wait for a member with no set left", () => {
    expect(endsRound([member("a", ["U", "U"], ["U"]), member("b", ["U"], [])], "a", set("U"))).toBe(true);
  });

  it("counts a Set Log without a side on both sides, and a sided one of an Exercise no longer unilateral as a set", () => {
    // Logged before sides were recorded: one set, then the second on both sides.
    const unsided = [member("a", ["U"], ["L", "R"]), member("b", ["U", "U"], [])];
    expect(endsRound(unsided, "a", set("L"))).toBe(false);
    expect(endsRound([member("a", ["U", "L"], ["R"]), member("b", ["U", "U"], [])], "a", set("R"))).toBe(true);
    // Logged by side before the Exercise stopped being unilateral.
    const sided = [member("a", ["L", "R"], ["U"]), member("b", ["U", "U", "U"], [])];
    expect(endsRound(sided, "a", set("U"))).toBe(true);
  });

  it("counts no warm-up toward a round", () => {
    const warmed = [member("a", ["u"], ["U"]), member("b", [], ["U"])];
    expect(endsRound(warmed, "a", set("U"))).toBe(false);
    expect(endsRound([member("a", ["u"], ["U"]), member("b", ["u", "U"], [])], "a", set("U"))).toBe(true);
  });

  it("follows a warm-up of the last member only, and none between its sides", () => {
    const members = [member("a", [], ["u", "U"]), member("b", [], ["u", "U"])];
    expect(endsRound(members, "a", set("u"))).toBe(false);
    expect(endsRound(members, "b", set("u"))).toBe(true);
    const sided = [member("a", [], ["U"]), { id: "b", logged: [], open: [warmUp("right")] }];
    expect(endsRound(sided, "b", warmUp("left"))).toBe(false);
    expect(endsRound([member("a", [], ["U"]), { id: "b", logged: [warmUp("left")], open: [] }], "b", warmUp("right"))).toBe(true);
  });
  const warmUp = (side: "left" | "right") => ({ setType: "warm-up" as const, side });
});

describe("the rows of a Superset member still to do", () => {
  const row = (side: "left" | "right" | null, extra = false) => ({ setType: "working" as const, side, extra });
  const sides = (member: Partial<RoundMember>) => setsToDo({ id: "a", logged: [], open: [], ...member }).map(({ side }) => side);

  it("is every row with a Set Prescription, and none once skipped", () => {
    expect(sides({ open: [row(null), row(null)] })).toEqual([null, null]);
    expect(sides({ open: [row(null)], skipped: true })).toEqual([]);
  });

  it("leaves out, without one, the row beyond the sets expected, unless it was added or is the other side of a set begun", () => {
    const done = [row(null), row(null)];
    expect(sides({ logged: done, open: [row(null)], expected: 2 })).toEqual([]);
    expect(sides({ logged: done, open: [row(null)], expected: 3 })).toEqual([null]);
    expect(sides({ logged: done, open: [row(null, true)], expected: 2 })).toEqual([null]);
    expect(sides({ logged: [row("left")], open: [row("right")], expected: 1 })).toEqual(["right"]);
    expect(sides({ logged: [row("left"), row("right")], open: [row("left")], expected: 2 })).toEqual([]);
  });
});

type Dated = Omit<RoundMember, "logged"> & { logged: { id: string; recordedAt: number; setType: "working"; side: null }[] };

describe("a round closed without a set logged", () => {
  const working = { setType: "working" as const, side: null };
  const log = (id: string, recordedAt: number) => ({ ...working, id, recordedAt });
  const a: Dated = { id: "a", logged: [log("a1", 1)], open: [working] };
  const b: Dated = { id: "b", logged: [], open: [working] };

  it("is that of the latest set, once nothing waits in it any more", () => {
    expect(roundClosedBy([a, b], [a, { ...b, skipped: true }])).toEqual({ memberId: "a", setLogId: "a1" });
    expect(roundClosedBy([a, b], [a, { ...b, open: [] }])).toEqual({ memberId: "a", setLogId: "a1" });
    expect(roundClosedBy([a, b], [{ ...a, skipped: true }, b])).toBeNull();
    expect(
      roundClosedBy(
        [a, b],
        [
          { ...a, skipped: true },
          { ...b, skipped: true },
        ],
      ),
    ).toEqual({ memberId: "a", setLogId: "a1" });
  });

  it("is none before a first set, nor where the round had ended", () => {
    expect(roundClosedBy([{ ...a, logged: [] }, b], [{ ...a, logged: [] }])).toBeNull();
    const closed = { ...b, logged: [log("b1", 2)] };
    expect(roundClosedBy([a, closed], [a, { ...closed, skipped: true }])).toBeNull();
  });
});

describe("the sets of a round", () => {
  const log = (id: string, side: "left" | "right" | null = null, setType: "working" | "warm-up" = "working") => ({
    id,
    side,
    setType,
    recordedAt: Number(id.replace(/\D/g, "")),
  });
  const a = { logged: [log("a1", "left"), log("a2", "right"), log("a4", "left"), log("a6", "right")] };
  const b = { logged: [log("b3", null, "warm-up"), log("b5"), log("b7")] };
  const of = (closing: string, asked: string[] = []) => roundSets([a, b], closing, new Set(asked)).sort();

  it("is each member's n-th set up to the one that closed it, both sides of a unilateral one", () => {
    expect(of("b5")).toEqual(["a1", "a2", "b5"]);
    // b7 came after it.
    expect(of("a6")).toEqual(["a4", "a6"]);
    expect(of("b7")).toEqual(["a4", "a6", "b7"]);
    expect(of("a4")).toEqual(["a4"]);
  });

  it("leaves out what was asked about before, but for the set that closed it", () => {
    expect(of("b7", ["a4", "a6", "b7"])).toEqual(["b7"]);
  });

  it("is a warm-up's own Exercise alone, and one set of an Exercise in no Superset", () => {
    expect(of("b3")).toEqual(["b3"]);
    expect(roundSets([a], "a2", new Set())).toEqual(["a2"]);
  });
});

describe("which members of a Superset are done with the round under way", () => {
  const done = (exercises: SequencedExercise[], finished: string[] = []) =>
    doneThisRound(exercises, (e) => !finished.includes(e.id)).map((e) => e.id);
  const pair = (b: { unilateral?: boolean } = {}) => [exercise("A", { superset: "s" }), exercise("B", { superset: "s", ...b })];

  it("is none before a set, the one ahead within a round, and none once the round is done", () => {
    expect(done(pair())).toEqual([]);
    expect(done(after(pair(), "A"))).toEqual(["A"]);
    expect(done(after(pair(), "B"))).toEqual(["B"]);
    expect(done(after(pair(), "A", "B"))).toEqual([]);
  });

  it("counts a unilateral Exercise's set once both sides are done", () => {
    expect(done(after(pair({ unilateral: true }), "B:left"))).toEqual([]);
    expect(done(after(pair({ unilateral: true }), "B:left", "B:right"))).toEqual(["B"]);
  });

  it("counts no warm-up", () => {
    expect(done(after(pair(), "A:warm-up"))).toEqual([]);
  });

  it("keeps one with nothing left to do, which the others no longer wait for", () => {
    expect(done(after(pair(), "A", "B", "A"), ["B"])).toEqual(["B"]);
    expect(done(after(pair(), "A"), ["A", "B"])).toEqual(["A", "B"]);
  });

  it("is, for every small Superset, never all of those with sets left, and always those without", () => {
    const counts = [0, 1, 2, 3];
    for (const size of [2, 3]) {
      for (let code = 0; code < (counts.length * 2) ** size; code++) {
        const members = Array.from({ length: size }, (_, i) => {
          const digit = Math.floor(code / (counts.length * 2) ** i) % (counts.length * 2);
          return { sets: digit % counts.length, toDo: digit >= counts.length, id: String(i) };
        });
        const exercises = members.map(({ id, sets }) => after([exercise(id, { superset: "s" })], ...Array(sets).fill(id))[0]);
        const toDo = members.filter((m) => m.toDo);
        const marked = done(
          exercises,
          members.filter((m) => !m.toDo).map((m) => m.id),
        );
        const fewest = Math.min(...toDo.map((m) => m.sets));
        expect(marked).toEqual(members.filter((m) => !m.toDo || m.sets > fewest).map((m) => m.id));
        // One with sets left is never marked, so that there is a half to light.
        expect(toDo.length === 0 || toDo.some((m) => !marked.includes(m.id))).toBe(true);
      }
    }
  });
});
