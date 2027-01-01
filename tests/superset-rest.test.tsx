import { liveSessionOf, type ExerciseSetsRead, type OpenRow } from "../src/components/session/liveSessionModule";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";

// The rest of a Superset follows the last set of a round, through the live Session's own interface.

const exercise = (id: string, unilateral: boolean): BundledExercise => ({
  id,
  name: id,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral,
  cues: [],
});

const START = new Date(2026, 2, 11, 12).getTime();
beforeEach(() => void jest.useFakeTimers({ now: START }));
afterEach(() => void jest.useRealTimers());

interface Member {
  name: string;
  sets: number;
  unilateral?: boolean;
  /** Its prescribed rest, seconds. */
  rest?: number;
}

/** One Superset of `members`, in order. */
const setup = (members: readonly Member[], others: readonly string[] = []) => {
  const api = createAppDataApi(openTestDatabase(), [
    ...members.map(({ name, unilateral = false }) => exercise(name, unilateral)),
    ...others.map((name) => exercise(name, false)),
  ]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  api.setRestSettings({ ...api.getRestSettings(), adaptRest: false });
  const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
  const push = api.addWorkoutTemplate(program.id, "Push A");
  const slots = members.map(({ name, sets, rest = 90 }) => {
    const slot = api.addExerciseSlot(push.id, name);
    api.updateSetPrescription(slot.id, { ...slot, sets, restSeconds: rest });
    return slot.id;
  });
  if (slots.length > 1) api.groupSuperset(push.id, slots);
  const { id } = api.startSession({ workoutTemplateId: push.id });
  const live = liveSessionOf(api, id);
  const sets = (name: string) => live.read().exercises.find((e) => e.exercise.exerciseId === name)!;
  const open = (of: ExerciseSetsRead) => of.rows.find((row): row is OpenRow => row.kind === "open")!;
  let at = START;
  /** Logs the next set of `name`, and says how long a rest it started; 0 for none. */
  const log = (name: string) => {
    live.type(sets(name), open(sets(name)), { load: "60", amount: "8" });
    live.endRest(at);
    at += 60_000;
    live.log(sets(name), open(sets(name)), at);
    const { rest } = api.getSession(id)!;
    return rest?.startedAt === at ? (rest.endsAt - at) / 1000 : 0;
  };
  /** Does the Session as it is offered, and says each set with its side and whether a rest followed, e.g. "A B* A B*". */
  const play = () => {
    const done: string[] = [];
    for (let next = live.read().next; next && done.length < 40; next = live.read().next) {
      const { exerciseId } = next.exercise;
      const side = next.row.side?.[0] ?? "";
      done.push(`${exerciseId}${side}${log(exerciseId) > 0 ? "*" : ""}`);
    }
    return done.join(" ");
  };
  return { api, id, live, sets, open, log, play };
};

const two = (a: Partial<Member> = {}, b: Partial<Member> = {}): Member[] => [
  { name: "A", sets: 2, ...a },
  { name: "B", sets: 2, ...b },
];

describe("the rest of a Superset", () => {
  it("follows each round of uneven sets, also the rounds one Exercise does alone", () => {
    expect(setup(two({ sets: 4 }, { sets: 2 })).play()).toBe("A B* A B* A* A*");
  });

  it("follows each round of three Exercises as they drop out", () => {
    const members = [
      { name: "A", sets: 3 },
      { name: "B", sets: 2 },
      { name: "C", sets: 1 },
    ];
    expect(setup(members).play()).toBe("A B C* A B* A*");
  });

  it("follows both sides of a unilateral Exercise that stands last", () => {
    expect(setup(two({}, { unilateral: true })).play()).toBe("A Bl Br* A Bl Br*");
  });

  it("follows both sides of a unilateral Exercise that stands first", () => {
    expect(setup(two({ unilateral: true })).play()).toBe("Al Ar B* Al Ar B*");
  });

  it("follows the round where both are unilateral and uneven", () => {
    expect(setup(two({ unilateral: true, sets: 2 }, { unilateral: true, sets: 1 })).play()).toBe("Al Ar Bl Br* Al Ar*");
  });

  it("waits for the others when a round is done out of order", () => {
    const { log } = setup(two());
    expect([log("B"), log("A"), log("A"), log("B")]).toEqual([0, 90, 0, 90]);
  });

  it("goes on between rounds once its last Exercise is skipped", () => {
    const { live, sets, play } = setup(two({ sets: 3 }, { sets: 3 }));
    live.skip([sets("B").exercise], { go: false });
    expect(play()).toBe("A* A* A*");
  });

  it("goes on between rounds when an Exercise gets an extra set", () => {
    const { live, sets, play } = setup(two());
    live.addSet(sets("A"));
    expect(play()).toBe("A B* A B* A*");
  });

  it("waits for an extra set of the other", () => {
    const { live, sets, play } = setup(two());
    live.addSet(sets("A"));
    live.addSet(sets("B"));
    expect(play()).toBe("A B* A B* A B*");
  });

  it("does not wait for a set that was taken away", () => {
    const { live, sets, open, play } = setup(two());
    live.removeSet(sets("B"), open(sets("B")));
    expect(play()).toBe("A B* A*");
  });

  it("lasts as long as that of the Superset's last Exercise, also after an earlier one", () => {
    const { log } = setup(two({ sets: 2, rest: 30 }, { sets: 1, rest: 150 }));
    expect([log("A"), log("B"), log("A")]).toEqual([0, 150, 150]);
  });

  it("is as long again when gone back to, also after an earlier Exercise's set", () => {
    const { api, id, live, log } = setup(two({ sets: 2, rest: 30 }, { sets: 1, rest: 150 }));
    for (const name of ["A", "B", "A"]) log(name);
    live.endRest(START + 600_000);
    // Ended after its time, so there is nothing left of it to run on.
    live.restAgain(START + 600_000);
    expect(api.getSession(id)!.rest).toMatchObject({
      startedAt: START + 600_000,
      endsAt: START + 750_000,
    });
  });

  it("is said of the next set before it is logged", () => {
    const { live, sets, open, log } = setup(two({ sets: 2 }, { sets: 1 }));
    const due = (name: string) => live.restAfter({ ...sets(name), row: open(sets(name)) }).seconds;
    expect([due("A"), due("B")]).toEqual([0, 0]);
    log("A");
    expect(due("B")).toBe(90);
    log("B");
    expect(due("A")).toBe(90);
  });

  it("follows both sides of a unilateral Exercise that stands between others", () => {
    const members = [
      { name: "A", sets: 1 },
      { name: "B", sets: 2, unilateral: true },
      { name: "C", sets: 1 },
    ];
    expect(setup(members).play()).toBe("A Bl Br C* Bl Br*");
  });

  it("asks for every set of each round, both sides included, and none of the round before", () => {
    const { live, log } = setup(two({ sets: 3, unilateral: true }, { sets: 1 }));
    const asked: string[] = [];
    for (const name of ["A", "A", "B", "A", "A", "A", "A"]) {
      if (log(name) === 0) continue;
      const sets = live.around(live.read(), true).justDone;
      asked.push(sets.map(({ exercise: of, row }) => `${of.exerciseId}${row.log.side?.[0] ?? ""}`).join(" "));
    }
    expect(asked).toEqual(["B Al Ar", "Al Ar", "Al Ar"]);
  });
});

describe("the rest of a Superset made while training", () => {
  const freestyle = () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("A", false), exercise("B", false)]);
    api.setWeightUnit("kg");
    api.createGymProfile(presetSettings("commercial"));
    const { id } = api.startSession({});
    const live = liveSessionOf(api, id);
    for (const name of ["A", "B"]) live.addExercise(name, { go: false });
    const sets = (name: string) => live.read().exercises.find((e) => e.exercise.exerciseId === name)!;
    let at = START;
    const log = (name: string) => {
      const row = () => sets(name).rows.find((r): r is OpenRow => r.kind === "open")!;
      live.type(sets(name), row(), { load: "60", amount: "8" });
      live.endRest(at);
      at += 60_000;
      live.log(sets(name), row(), at);
      return api.getSession(id)!.rest?.startedAt === at;
    };
    return { live, sets, log };
  };

  it("follows each round of Exercises nobody planned the sets of", () => {
    const { live, sets, log } = freestyle();
    live.changeSuperset(sets("A").exercise, sets("B").exercise);
    expect(["A", "B", "A", "B", "A", "B"].map(log)).toEqual([false, true, false, true, false, true]);
  });

  it("waits for an Exercise that joins behind until it has done as many sets", () => {
    const { live, sets, log } = freestyle();
    log("A");
    log("A");
    live.changeSuperset(sets("A").exercise, sets("B").exercise);
    expect(["B", "A", "B", "B"].map(log)).toEqual([true, false, true, true]);
  });
});

/** The Set Logs the rest is asked about, by id, and which of them it followed. */
const askedOf = (live: ReturnType<typeof setup>["live"]) => live.around(live.read(), true).justDone;
const idsOf = (live: ReturnType<typeof setup>["live"]) =>
  askedOf(live)
    .map(({ row }) => row.log.id)
    .sort();
/** The id of the n-th Set Log of `name`, from 1, by the time each was recorded. */
const logId = (api: ReturnType<typeof setup>["api"], id: string, name: string, n: number) =>
  api
    .getSession(id)!
    .exercises.filter((e) => e.exerciseId === name)
    .flatMap((e) => e.setLogs)
    .sort((a, b) => a.recordedAt - b.recordedAt)[n - 1].id;

describe("an added set of a Superset takes its turn in the round it is waited for in", () => {
  const plus = (members: readonly Member[], ...extra: string[]) => {
    const session = setup(members);
    for (const name of extra) session.live.addSet(session.sets(name));
    return session.play();
  };

  it("when the shorter Exercise stands last, first or between", () => {
    expect(plus(two({ sets: 4 }, { sets: 1 }), "B")).toBe("A B* A B* A* A*");
    expect(plus(two({ sets: 1 }, { sets: 4 }), "A")).toBe("A B* A B* B* B*");
    const three = [
      { name: "A", sets: 4 },
      { name: "B", sets: 1 },
      { name: "C", sets: 2 },
    ];
    expect(plus(three, "B")).toBe("A B C* A B C* A* A*");
  });

  it("when both have more than one set added", () => {
    expect(plus(two(), "A", "A", "B", "B")).toBe("A B* A B* A B* A B*");
  });

  it("when a unilateral Exercise gets one", () => {
    expect(plus(two({ sets: 3 }, { sets: 1, unilateral: true }), "B", "B")).toBe("A Bl Br* A Bl Br* A*");
  });

  it("when a unilateral Exercise gets one and the other has fewer", () => {
    expect(plus(two({ sets: 1 }, { sets: 3, unilateral: true }), "A")).toBe("A Bl Br* A Bl Br* Bl Br*");
  });
});

describe("the rest of a Superset once its last Exercise is skipped", () => {
  const uneven = (first: number, last: number) => two({ sets: 3, rest: first }, { sets: 3, rest: last });

  it.each([0, 30])("is still the last one's, also where the one before says %i s, in the plan and in the player", (first) => {
    for (const go of [false, true]) {
      const { live, sets, log } = setup(uneven(first, 90));
      live.skip([sets("B").exercise], { go });
      expect([log("A"), log("A")]).toEqual([90, 90]);
    }
  });

  it.each([0, 30])("follows the set whose round the skip closes, where the one before says %i s", (first) => {
    for (const go of [false, true]) {
      const { api, id, live, sets, log } = setup(uneven(first, 90));
      log("A");
      expect(api.getSession(id)!.rest).toBeNull();
      jest.setSystemTime(START + 70_000);
      live.skip([sets("B").exercise], { go });
      expect(api.getSession(id)!.rest).toMatchObject({
        startedAt: START + 60_000,
        endsAt: START + 150_000,
      });
      expect(idsOf(live)).toEqual([logId(api, id, "A", 1)]);
    }
  });

  it("starts none where the rest would be over already", () => {
    const { api, id, live, sets, log } = setup(two());
    log("A");
    jest.setSystemTime(START + 600_000);
    live.skip([sets("B").exercise], { go: false });
    expect(api.getSession(id)!.rest).toBeNull();
  });

  it("starts none after a round already closed, which keeps its rest", () => {
    const { api, id, live, sets, log } = setup(two({ sets: 3 }, { sets: 3 }));
    log("A");
    log("B");
    const { rest } = api.getSession(id)!;
    live.skip([sets("B").exercise], { go: false });
    expect(api.getSession(id)!.rest).toEqual(rest);
  });

  it("takes the rest back with the skip", () => {
    const { api, id, live, sets, log } = setup(two());
    log("A");
    jest.setSystemTime(START + 70_000);
    live.skip([sets("B").exercise], { go: false })();
    expect(api.getSession(id)!.rest).toBeNull();
    // The round is open again: it closes, and is asked about whole, with B's set.
    expect(log("B")).toBe(90);
    expect(idsOf(live)).toEqual([logId(api, id, "A", 1), logId(api, id, "B", 1)].sort());
  });

  it("starts when the skipped one is a middle Exercise that was all the round waited for", () => {
    const three = ["A", "B", "C"].map((name) => ({ name, sets: 2 }));
    const { api, id, live, sets, log } = setup(three);
    log("A");
    log("C");
    live.skip([sets("B").exercise], { go: false });
    expect(api.getSession(id)!.rest).toMatchObject({
      startedAt: START + 120_000,
    });
  });

  it("starts when the sets a round waits for are taken away", () => {
    const { api, id, live, sets, open, log } = setup(two({ sets: 2 }, { sets: 2 }));
    log("A");
    log("B");
    log("A");
    jest.setSystemTime(START + 190_000);
    live.removeSet(sets("B"), open(sets("B")));
    expect(api.getSession(id)!.rest).toMatchObject({
      startedAt: START + 180_000,
      endsAt: START + 270_000,
    });
  });

  it("starts when going on drops the added set a round waits for", () => {
    const { api, id, live, sets, log } = setup(two({ sets: 2 }, { sets: 1 }));
    log("A");
    log("B");
    live.addSet(sets("B"));
    log("A");
    jest.setSystemTime(START + 190_000);
    live.goOn(sets("A").exercise, sets("A").exercise);
    expect(api.getSession(id)!.rest).toMatchObject({
      startedAt: START + 180_000,
    });
  });

  it("is what the Session is timed with and rested with again, and says its figure on the skipped one alone", () => {
    const { api, id, live, sets, log } = setup(uneven(0, 90));
    const before = live.read().length.allSeconds;
    live.skip([sets("B").exercise], { go: false });
    expect(live.restsAfter(sets("A").exercise)).toBe(false);
    // Three sets of 42 s, setting up, and two rests between them.
    expect(live.read().length.leftSeconds).toBe(3 * 42 + 60 + 2 * 90);
    expect(before).toBeGreaterThan(0);
    log("A");
    live.endRest(START + 600_000);
    live.restAgain(START + 600_000);
    expect(api.getSession(id)!.rest).toMatchObject({ endsAt: START + 690_000 });
  });
});

describe("what a round's rest asks about", () => {
  it("is every set of the round, whatever warm-up stands between them", () => {
    const { api, id, live, sets, open, log } = setup(two());
    log("A");
    live.warmUp(sets("B"), [{ loadKg: kg(20), reps: 5 }]);
    live.log(sets("B"), open(sets("B")), START + 70_000);
    log("B");
    expect(idsOf(live)).toEqual([logId(api, id, "A", 1), logId(api, id, "B", 2)].sort());
  });

  it("is the round's own set of an Exercise that ran ahead, and the other at its own round", () => {
    const { api, id, live, log } = setup(two());
    for (const name of ["A", "A", "B"]) log(name);
    expect(idsOf(live)).toEqual([logId(api, id, "A", 1), logId(api, id, "B", 1)].sort());
    log("B");
    expect(idsOf(live)).toEqual([logId(api, id, "A", 2), logId(api, id, "B", 2)].sort());
  });

  it("is no set asked about already, once a set is added beside a round that closed", () => {
    const { api, id, live, sets, log } = setup(two({ sets: 2 }, { sets: 1 }));
    for (const name of ["A", "B", "A"]) log(name);
    expect(idsOf(live)).toEqual([logId(api, id, "A", 2)]);
    live.addSet(sets("B"));
    log("B");
    expect(idsOf(live)).toEqual([logId(api, id, "B", 2)]);
  });

  it("keeps its sets when a member is skipped, swapped or split off during the rest", () => {
    const changes = [
      (s: ReturnType<typeof setup>) => s.live.skip([s.sets("A").exercise], { go: false }),
      (s: ReturnType<typeof setup>) =>
        s.live.swap(s.sets("A").exercise.id, "C", {
          updateWorkoutTemplate: false,
        }),
      (s: ReturnType<typeof setup>) => s.live.changeSuperset(s.sets("A").exercise, null),
    ];
    for (const change of changes) {
      const session = setup(two(), ["C"]);
      session.log("A");
      session.log("B");
      const asked = idsOf(session.live);
      change(session);
      expect(idsOf(session.live)).toEqual(asked);
      expect(asked).toHaveLength(2);
    }
  });

  it("is each side of a unilateral Exercise once, also when it does a round alone after a skip", () => {
    const { api, id, live, sets, log } = setup(two({ sets: 2, unilateral: true }, { sets: 2 }));
    live.skip([sets("B").exercise], { go: false });
    log("A");
    expect(idsOf(live)).toEqual([logId(api, id, "A", 1)]);
    log("A");
    expect(idsOf(live)).toEqual([logId(api, id, "A", 2)]);
  });

  it("marks only the set the rest followed as the one to take back", () => {
    const { api, id, live, log } = setup(two({ sets: 1 }, { sets: 1, unilateral: true }));
    for (const name of ["A", "B", "B"]) log(name);
    expect(
      askedOf(live)
        .filter(({ closing }) => closing)
        .map(({ row }) => row.log.id),
    ).toEqual([logId(api, id, "B", 2)]);
  });
});

describe("the one set a rest takes back", () => {
  const closing = (members: readonly Member[], names: readonly string[]) => {
    const session = setup(members);
    for (const name of names) session.log(name);
    return {
      ...session,
      marked: askedOf(session.live)
        .filter((set) => set.closing)
        .map(({ row }) => row.log.id),
    };
  };

  it("is the side that closed it, of a unilateral Exercise that stands first", () => {
    const { api, id, marked } = closing(two({ sets: 1, unilateral: true }, { sets: 1 }), ["B", "A", "A"]);
    expect(marked).toEqual([logId(api, id, "A", 2)]);
  });

  it("is the left side where that was done second", () => {
    const { api, id, live, sets, open } = setup(two({ sets: 1 }, { sets: 1, unilateral: true }));
    live.log(sets("A"), open(sets("A")), START + 1, {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(60),
      rir: null,
    });
    for (const [at, side] of [
      [2, "right"],
      [3, "left"],
    ] as const)
      live.logBeside(
        sets("B").exercise.id,
        { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null, side },
        START + at,
      );
    expect(askedOf(live).filter((set) => set.closing)).toMatchObject([{ row: { log: { side: "left" } } }]);
    expect(api.getSession(id)!.rest?.startedAt).toBe(START + 3);
  });

  it("is one of three Exercises' sets, each other of them only asked its reps", () => {
    const members = ["A", "B", "C"].map((name) => ({ name, sets: 1, unilateral: true }));
    const { live, marked } = closing(members, ["A", "A", "B", "B", "C", "C"]);
    expect(askedOf(live)).toHaveLength(6);
    expect(marked).toHaveLength(1);
  });
});

describe("the time left partly through a Superset's round", () => {
  const seconds = (members: readonly Member[], names: readonly string[]) => {
    const session = setup(members);
    for (const name of names) session.log(name);
    return session.live.read().length.leftSeconds;
  };

  it("has the rest that ends the round, after the first Exercise, its first side, or an added set", () => {
    // Sets of 42 s, rests of 90 s, a minute to set up what was not begun.
    expect(seconds(two({ sets: 2 }, { sets: 1 }), ["A"])).toBe(2 * 42 + 90 + 60);
    expect(seconds(two({ sets: 2, unilateral: true }, { sets: 1 }), ["A"])).toBe(4 * 42 + 90 + 60);
    const added = setup(two({ sets: 1 }, { sets: 1 }));
    added.live.addSet(added.sets("A"));
    added.log("A");
    expect(added.live.read().length.leftSeconds).toBe(2 * 42 + 90 + 60);
  });
});

describe("a unilateral Exercise nobody planned, in a Superset", () => {
  const freestyle = (unilateral: readonly string[], lastTime = 0) => {
    const names = ["A", "B"];
    const api = createAppDataApi(
      openTestDatabase(),
      names.map((name) => exercise(name, unilateral.includes(name))),
    );
    api.setWeightUnit("kg");
    api.createGymProfile(presetSettings("commercial"));
    api.setRestSettings({ ...api.getRestSettings(), adaptRest: false });
    const entry = {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(60),
      rir: null,
    } as const;
    if (lastTime > 0) {
      jest.setSystemTime(START - 7 * 86_400_000);
      const before = api.startSession({});
      for (const name of unilateral) {
        const { id } = api.addSessionExercise(before.id, name);
        for (let i = 0; i < lastTime; i++) api.recordSetLog(id, { ...entry, side: i % 2 ? "right" : "left" }, START - 1000 + i);
      }
      api.finishSession(before.id);
      jest.setSystemTime(START);
    }
    const { id } = api.startSession({});
    const live = liveSessionOf(api, id);
    for (const name of names) live.addExercise(name, { go: false });
    const sets = (name: string) => live.read().exercises.find((e) => e.exercise.exerciseId === name)!;
    live.changeSuperset(sets("A").exercise, sets("B").exercise);
    const row = (name: string) => sets(name).rows.find((r): r is OpenRow => r.kind === "open")!;
    let at = START;
    /** Logs the next set, and says the rest foretold of it and whether one started. */
    const log = (name: string) => {
      live.type(sets(name), row(name), { load: "60", amount: "8" });
      live.endRest(at);
      at += 60_000;
      const foretold = live.restAfter({ ...sets(name), row: row(name) }).seconds > 0;
      live.log(sets(name), row(name), at);
      const rested = api.getSession(id)!.rest?.startedAt === at;
      expect(rested).toBe(foretold);
      return rested;
    };
    return { live, sets, log };
  };
  /** Each round: the sides of A, then B, then one more set of A, whose first side never rests. */
  const beyond = (a: string[], lastTime = 0) => {
    const { live, sets, log } = freestyle(a, lastTime);
    const round = (name: string) => (a.includes(name) ? [log(name), log(name)] : [log(name)]);
    for (let i = 0; i < 3; i++) {
      round("A");
      round("B");
    }
    live.anotherSet(sets("A").exercise);
    return { log };
  };

  it("rests after neither first side beyond the sets expected", () => {
    const { log } = beyond(["A"]);
    expect([log("A"), log("A")]).toEqual([false, true]);
    expect([log("A"), log("A")]).toEqual([false, true]);
  });

  it("rests after no first side where last time left an odd count", () => {
    const { log } = freestyle(["A"], 3);
    for (const name of ["A", "A", "B", "B"]) log(name);
    // A's third side is the last expected of it: its partner still comes.
    expect([log("A"), log("A")]).toEqual([false, true]);
  });

  it("waits for the other side of the other Exercise, beyond its sets too", () => {
    const { log } = freestyle(["B"], 1);
    expect([log("A"), log("B"), log("B")]).toEqual([false, false, true]);
    expect([log("B"), log("A"), log("B")]).toEqual([false, false, true]);
  });

  it("rests after no first side where both are unilateral", () => {
    const { log } = freestyle(["A", "B"], 1);
    expect([log("A"), log("A"), log("B"), log("B")]).toEqual([false, false, false, true]);
    expect([log("B"), log("B")]).toEqual([false, true]);
  });
});

describe("going back to the rest once the Exercise done last is no longer to do", () => {
  const LATER = START + 600_000;
  /** Goes back to resting, long after every rest, and says for how many seconds. */
  const again = ({ api, id, live }: Pick<ReturnType<typeof setup>, "api" | "id" | "live">) => {
    live.endRest(LATER);
    live.restAgain(LATER);
    return (api.getSession(id)!.rest!.endsAt - LATER) / 1000;
  };
  /** A, B in one Superset with rests that differ from each other and from the default of 90 s. */
  const pair = (a: number, b: number) => setup(two({ sets: 3, rest: a }, { sets: 3, rest: b }), ["C"]);
  const RESTS = [
    [30, 120],
    [120, 30],
  ] as const;

  it.each(RESTS)("lasts as long as the skipped last one says, A %i s and B %i s, in the plan and in the player", (a, b) => {
    for (const go of [false, true]) {
      const session = pair(a, b);
      session.log("A");
      session.live.skip([session.sets("B").exercise], { go });
      expect(again(session)).toBe(b);
    }
  });

  it.each(RESTS)("does so where the skipped one was done last, A %i s and B %i s", (a, b) => {
    for (const name of ["A", "B"]) {
      for (const go of [false, true]) {
        const session = pair(a, b);
        session.log("A");
        session.log("B");
        if (name === "A") session.log("A");
        session.live.skip([session.sets(name).exercise], { go });
        expect(again(session)).toBe(b);
      }
    }
  });

  it.each(RESTS)("does so where the whole Superset was skipped, A %i s and B %i s", (a, b) => {
    const session = pair(a, b);
    session.log("A");
    session.live.skip([session.sets("A").exercise, session.sets("B").exercise], { go: true });
    expect(again(session)).toBe(b);
  });

  it.each(["A", "B"])("does so where %s, done last, was swapped out", (name) => {
    const session = pair(30, 120);
    session.log("A");
    if (name === "B") session.log("B");
    session.live.swap(session.sets(name).exercise.id, "C", { updateWorkoutTemplate: false });
    expect(again(session)).toBe(120);
  });

  it.each(["skipped", "swapped out"])("lasts as long as an Exercise in no Superset says, once it is %s", (how) => {
    const session = setup([{ name: "A", sets: 3, rest: 150 }], ["C"]);
    session.log("A");
    const { id } = session.sets("A").exercise;
    if (how === "skipped") session.live.skip([session.sets("A").exercise], { go: true });
    else session.live.swap(id, "C", { updateWorkoutTemplate: false });
    expect(again(session)).toBe(150);
  });
});

describe("a round closed after a set was logged elsewhere", () => {
  /** A and B of one Superset with 120 s rests, and C on its own, which rests for the default 90 s. */
  const elsewhere = (b = 2) => {
    const session = setup(two({ sets: 2, rest: 120 }, { sets: b, rest: 120 }), ["C"]);
    session.live.addExercise("C", { go: false });
    return session;
  };
  /** The rest and the Set Logs it asks about, before `act`, done five seconds after the last set, and after. */
  const around = ({ api, id, live }: ReturnType<typeof setup>, act: () => void) => {
    const held = () => ({ rest: api.getSession(id)!.rest, asked: idsOf(live) });
    const before = held();
    jest.setSystemTime(before.rest!.startedAt + 5000);
    act();
    return { before, after: held() };
  };

  it("leaves that set's rest on a skip, in the plan and in the player", () => {
    for (const go of [false, true]) {
      const session = elsewhere();
      session.log("A");
      session.log("C");
      const { before, after } = around(session, () => session.live.skip([session.sets("B").exercise], { go }));
      expect(after).toEqual(before);
    }
  });

  it("leaves it when the sets the round waits for are taken away", () => {
    const session = elsewhere();
    const { live, sets, open, log } = session;
    log("A");
    log("B");
    log("A");
    log("C");
    const { before, after } = around(session, () => live.removeSet(sets("B"), open(sets("B"))));
    expect(after).toEqual(before);
  });

  it("leaves it when going on drops the added set the round waits for", () => {
    const session = elsewhere(1);
    const { live, sets, log } = session;
    log("A");
    log("B");
    live.addSet(sets("B"));
    log("A");
    log("C");
    const { before, after } = around(session, () => live.goOn(sets("A").exercise, sets("C").exercise));
    expect(after).toEqual(before);
  });

  it("leaves the rest of a warm-up logged since, also one of the Superset's own", () => {
    for (const name of ["B", "C"]) {
      const session = elsewhere();
      const { api, id, live, sets, log } = session;
      log("A");
      live.logBeside(
        sets(name).exercise.id,
        { setType: "warm-up", loadKg: kg(20), measure: "reps", amount: 8, rir: null, side: null },
        START + 120_000,
      );
      const { rest } = api.getSession(id)!;
      jest.setSystemTime(START + 125_000);
      live.skip([sets("B").exercise], { go: false });
      expect(api.getSession(id)!.rest).toEqual(rest);
    }
  });

  it("starts none once that set's rest is over, and none where another Superset's set came after", () => {
    const session = elsewhere();
    const { api, id, live, sets, log } = session;
    log("A");
    log("C");
    live.endRest(START + 600_000);
    jest.setSystemTime(START + 125_000);
    live.skip([sets("B").exercise], { go: false });
    expect(api.getSession(id)!.rest).toBeNull();
  });

  it("takes nothing of that set's rest back with the skip", () => {
    const session = elsewhere();
    const { live, sets, log } = session;
    log("A");
    log("C");
    const { before, after } = around(session, () => live.skip([sets("B").exercise], { go: false })());
    expect(after).toEqual(before);
  });

  it("is still asked about whole once the later set is taken back", () => {
    const { api, id, live, sets, log } = elsewhere();
    log("A");
    log("C");
    live.skip([sets("B").exercise], { go: false });
    live.unlog(logId(api, id, "C", 1));
    expect(idsOf(live)).toEqual([logId(api, id, "A", 1)]);
  });
});
