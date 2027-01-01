import { liveSessionOf, type ExerciseSetsRead, type OpenRow } from "../src/components/session/liveSessionModule";
import { sessionStoreOf } from "../src/components/session/sessionStore";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";

// The live Session through its own interface: the rules the player, the whole plan and the notification share.

const exercise = (id: string): BundledExercise => ({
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
  unilateral: false,
  cues: [],
});

const START = new Date(2026, 2, 11, 12).getTime();
beforeEach(() => void jest.useFakeTimers({ now: START }));
afterEach(() => void jest.useRealTimers());

/** Bench, Row and Curl, three sets each; with `superset` Bench and Row in turn. */
const setup = ({ superset = false } = {}) => {
  const api = createAppDataApi(openTestDatabase(), ["Bench", "Row", "Curl"].map(exercise));
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
  const push = api.addWorkoutTemplate(program.id, "Push A");
  const slots = ["Bench", "Row", "Curl"].map((id) => api.addExerciseSlot(push.id, id).id);
  if (superset) api.groupSuperset(push.id, slots.slice(0, 2));
  const { id } = api.startSession({ workoutTemplateId: push.id });
  const live = liveSessionOf(api, id);
  const sets = (name: string) => live.read().exercises.find((e) => e.exercise.exerciseId === name)!;
  const open = (of: ExerciseSetsRead) => of.rows.find((row): row is OpenRow => row.kind === "open")!;
  const next = () => live.read().next?.exercise.exerciseId;
  let at = START;
  const log = (name: string, load = "60", amount = "8") => {
    live.type(sets(name), open(sets(name)), { load, amount });
    at += 60_000;
    return live.log(sets(name), open(sets(name)), at);
  };
  const logged = (name: string) => api.getSession(id)!.exercises.find((e) => e.exerciseId === name)!.setLogs;
  return { api, id, live, sets, open, next, log, logged };
};

describe("skipping", () => {
  it("goes on with what comes after the Exercise being done, and Undo comes back to it", () => {
    const { live, sets, next, log } = setup();
    log("Row");
    expect(next()).toBe("Row");
    const undo = live.skip([sets("Row").exercise], { go: true });
    // Not back to Bench, which was passed over.
    expect(next()).toBe("Curl");
    undo();
    expect(next()).toBe("Row");
  });

  it("goes on with the other of a Superset when one of it is skipped", () => {
    const { live, sets, next } = setup({ superset: true });
    live.skip([sets("Bench").exercise], { go: true });
    expect(next()).toBe("Row");
  });

  it("comes back to the Exercise being done once it is brought back in the whole plan", () => {
    const { live, sets, next, log } = setup();
    log("Bench");
    const bench = sets("Bench").exercise;
    live.skip([bench], { go: false });
    expect(next()).toBe("Row");
    live.bringBack(bench.id);
    expect(next()).toBe("Bench");
  });

  it("leaves what is being done alone when another Exercise is skipped or brought back", () => {
    const { api, id, live, sets, next } = setup();
    live.turnTo(sets("Row").exercise.id);
    const curl = sets("Curl").exercise;
    live.skip([curl], { go: false });
    expect(next()).toBe("Row");
    live.bringBack(curl.id);
    expect(next()).toBe("Row");
    expect(api.getSession(id)!.exercises.map((e) => e.status)).toEqual(["active", "active", "active"]);
  });
});

describe("a logged set typed over", () => {
  it("is saved by whatever is done next, without being completed first", () => {
    const { live, sets, log, logged } = setup();
    log("Bench");
    live.edit(sets("Bench"), logged("Bench")[0], { amount: "12" });
    expect(logged("Bench")[0].amount).toBe(8);
    log("Bench");
    expect(logged("Bench").map((set) => set.amount)).toEqual([12, 8]);
  });

  it("is saved as it is left, and forgotten where it cannot be saved", () => {
    const { live, sets, log, logged } = setup();
    log("Bench");
    live.edit(sets("Bench"), logged("Bench")[0], { amount: "12" });
    live.leaveEdits();
    expect(logged("Bench")[0].amount).toBe(12);
    live.edit(sets("Bench"), logged("Bench")[0], { amount: "" });
    expect(live.editOf(sets("Bench"), logged("Bench")[0]).problems).not.toEqual([]);
    live.leaveEdits();
    expect(logged("Bench")[0].amount).toBe(12);
    expect(live.editOf(sets("Bench"), logged("Bench")[0]).typed).toEqual({});
  });

  it("does not read a load typed in kg as lb after the unit changed", () => {
    const { api, live, sets, log, logged } = setup();
    log("Bench");
    live.edit(sets("Bench"), logged("Bench")[0], { load: "80" });
    api.setWeightUnit("lb");
    sessionStoreOf(api).unitChanged();
    live.leaveEdits();
    expect(logged("Bench")[0].loadKg).toBe(kg(80));
    expect(live.editOf(sets("Bench"), logged("Bench")[0]).typed).toEqual({});
  });
});

describe("the sets of an Exercise", () => {
  it("read as the same object until something of its own changes", () => {
    const { live, sets, open } = setup();
    const [bench, row] = [sets("Bench"), sets("Row")];
    live.type(bench, open(bench), { load: "60" });
    expect(sets("Bench")).not.toBe(bench);
    expect(sets("Row")).toBe(row);
  });

  it("offer warm-ups toward the next load until the first Hard Set", () => {
    const { live, sets, open, log } = setup();
    live.type(sets("Bench"), open(sets("Bench")), { load: "100" });
    const helpers = live.helpers(sets("Bench"));
    expect(helpers).toMatchObject({ canWarmUp: true, hasPlates: true, warming: false });
    expect(helpers.warmUps().length).toBeGreaterThan(0);
    live.warmUp(sets("Bench"), helpers.warmUps());
    expect(live.helpers(sets("Bench")).warming).toBe(true);
    live.skipWarmUps(sets("Bench"));
    log("Bench", "100");
    expect(live.helpers(sets("Bench"))).toMatchObject({ canWarmUp: false, warming: false });
  });

  it("take a set back with its rest, and bring a deleted one back", () => {
    const { api, id, live, sets, log, logged } = setup();
    const { resting, undo } = log("Bench");
    expect(resting).toBe(true);
    undo();
    expect(logged("Bench")).toEqual([]);
    expect(api.getSession(id)!.rest).toBeNull();
    log("Bench");
    const [saved] = logged("Bench");
    const restore = live.deleteSet(sets("Bench"), saved.id);
    expect(logged("Bench")).toEqual([]);
    restore();
    expect(logged("Bench")).toEqual([saved]);
  });
});

it("is finished once, with the edit that was not completed", () => {
  const { live, sets, log, logged } = setup();
  log("Bench");
  live.edit(sets("Bench"), logged("Bench")[0], { amount: "12" });
  expect([live.finish(), live.finish()]).toEqual([true, false]);
  expect(logged("Bench")[0].amount).toBe(12);
});

describe("removing", () => {
  const names = (live: ReturnType<typeof setup>["live"]) => live.read().session.exercises.map((e) => e.exerciseId);
  const remove = (of: ReturnType<typeof setup>, name: string) =>
    of.live.remove(of.api.getSession(of.id)!.exercises.find((e) => e.exerciseId === name)!);

  it("goes on with what comes after the Exercise being done, and Undo comes back to it", () => {
    const session = setup();
    const { live, next, log } = session;
    log("Row");
    const undo = remove(session, "Row");
    // Not back to Bench, which was passed over.
    expect(next()).toBe("Curl");
    expect(names(live)).toEqual(["Bench", "Curl"]);
    undo();
    expect(next()).toBe("Row");
    expect(names(live)).toEqual(["Bench", "Row", "Curl"]);
    expect(session.logged("Row")).toHaveLength(1);
  });

  it("goes back to what is left where the last one being done is removed", () => {
    const session = setup();
    session.live.turnTo(session.sets("Curl").exercise.id);
    remove(session, "Curl");
    expect(session.next()).toBe("Bench");
  });

  it("goes on with the other of a Superset, which is a single Exercise from then on", () => {
    const session = setup({ superset: true });
    const { live, next, log } = session;
    log("Bench");
    expect(next()).toBe("Row");
    remove(session, "Row");
    expect(next()).toBe("Bench");
    expect(live.restsAfter(session.sets("Bench").exercise)).toBe(true);
    expect(live.read().session.exercises.map((e) => e.exerciseId)).toEqual(["Bench", "Curl"]);
  });

  it("leaves the set to do alone where another is removed, also the one done last", () => {
    const session = setup();
    session.log("Row");
    session.live.turnTo(session.sets("Curl").exercise.id);
    remove(session, "Bench");
    expect(session.next()).toBe("Curl");
  });

  it("ends the rest that followed a removed set, and no other", () => {
    const session = setup();
    const { live, log } = session;
    log("Bench");
    expect(live.read().session.rest).not.toBeNull();
    remove(session, "Row");
    expect(live.read().session.rest).not.toBeNull();
    remove(session, "Bench");
    expect(live.read().session.rest).toBeNull();
  });

  it("ends a rest gone back to after a removed set", () => {
    const session = setup();
    const { live, log } = session;
    log("Bench");
    const at = Date.now() + 10 * 60_000;
    live.endRest(at);
    live.restAgain(at + 1000);
    expect(live.read().session.rest).not.toBeNull();
    remove(session, "Bench");
    expect(live.read().session.rest).toBeNull();
  });

  it("does not go back to a rest ended early after its set is removed", () => {
    const session = setup();
    const { live, log } = session;
    log("Row");
    log("Bench");
    live.endRest(Date.now() + 120_000);
    remove(session, "Bench");
    live.restAgain(Date.now() + 121_000);
    // A rest of its own, not what was left of the removed set's.
    expect(live.read().session.rest?.startedAt).toBe(Date.now() + 121_000);
  });

  it("takes its sets and its time out of what the Session counts", () => {
    const session = setup();
    const { live, log } = session;
    const whole = live.read();
    log("Bench");
    remove(session, "Bench");
    const after = live.read();
    expect([after.done, after.left]).toEqual([0, 6]);
    expect(after.length.allSeconds).toBeLessThan(whole.length.allSeconds ?? 0);
    expect(after.nothingLogged).toBe(true);
  });

  it("saves an edit of a logged set before it goes, so that Undo brings it back as edited", () => {
    const session = setup();
    const { live, sets, log } = session;
    log("Bench", "60", "8");
    const row = sets("Bench").rows[0];
    if (row.kind !== "logged") throw new Error("no logged set");
    live.edit(sets("Bench"), row.log, { amount: "11" });
    const undo = remove(session, "Bench");
    undo();
    expect(session.logged("Bench").map((l) => l.amount)).toEqual([11]);
  });

  it("keeps what was typed into its sets for Undo", () => {
    const session = setup();
    const { live, sets, open } = session;
    live.type(sets("Row"), open(sets("Row")), { load: "45" });
    remove(session, "Row")();
    expect(open(sets("Row")).load).toBe("45");
  });

  it("leaves nothing where the only one is removed", () => {
    const session = setup();
    for (const name of ["Bench", "Row", "Curl"]) remove(session, name);
    expect(session.live.read().next).toBeNull();
    expect(session.live.read().session.exercises).toEqual([]);
  });
});
