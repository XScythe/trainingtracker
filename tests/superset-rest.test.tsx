import { liveSessionOf, type ExerciseSetsRead, type OpenRow } from "../src/components/session/liveSessionModule";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";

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
const setup = (members: readonly Member[]) => {
  const api = createAppDataApi(
    openTestDatabase(),
    members.map(({ name, unilateral = false }) => exercise(name, unilateral)),
  );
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
  api.groupSuperset(push.id, slots);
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
    expect(api.getSession(id)!.rest).toMatchObject({ startedAt: START + 600_000, endsAt: START + 750_000 });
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
