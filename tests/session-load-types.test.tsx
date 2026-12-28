import { router, Stack } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import AddCardioLogRoute from "../app/(tabs)/(train)/sessions/[id]/add-cardio";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { migrateToLatest, openTestDatabase } from "../src/data/testing";
import { sql } from "drizzle-orm";
import type { EquipmentCategory, LoadType, MovementPattern } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { displayToKg, km, kg } from "../src/domain/units";
import { chooseExercise, expectNames, expectPlan, expectSetLogs, offers } from "./support/set-table";
import { showAllSets, WholePlanRoute } from "./support/whole-plan";

jest.setTimeout(60000);

const exercise = (
  name: string,
  loadType: LoadType = "external",
  extra: Partial<Pick<BundledExercise, "unilateral" | "movementPattern">> = {},
): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
  ...extra,
});
const cardio: { movementPattern: MovementPattern } = { movementPattern: "cardio" };

const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("Dip", "bodyweight", { movementPattern: "vertical push" }),
    exercise("Assisted Pull-up", "assisted", { movementPattern: "vertical pull" }),
    exercise("Plank", "time"),
    exercise("Rowing Piece", "distance"),
    exercise("Split Squat", "external", { unilateral: true }),
    exercise("Treadmill", "distance", cardio),
    exercise("Cycling", "time", cardio),
    exercise("Bench Press"),
  ]);
  api.setWeightUnit(unit);
  return { api, session: api.startSession() };
};

const openAt = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  await renderRouter(
    { _layout: Layout, "sessions/[id]/index": WholePlanRoute, "sessions/[id]/add-cardio": AddCardioLogRoute },
    { initialUrl: url },
  );
  await showAllSets();
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text);
};

describe("Load Types in the Session screen", () => {
  it("names the load of a bodyweight Exercise as added and an assisted one as assistance, and signs it when logged", async () => {
    const { api, session } = setup();
    api.addSessionExercise(session.id, "Dip");
    api.addSessionExercise(session.id, "Assisted_Pull-up");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Added load (kg) set 1 Dip"), "20");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Dip"), "10");
    await press("Log set 1 Dip");
    await fireEvent.changeText(screen.getByLabelText("Assistance (kg) set 1 Assisted Pull-up"), "25");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Assisted Pull-up"), "6");
    await press("Log set 1 Assisted Pull-up");
    expectSetLogs(["1. +20 kg × 10 reps · working", "1. −25 kg × 6 reps · working"]);
    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs[0].loadKg)).toEqual([20, 25]);
  });

  it("logs a distance Exercise in the user's distance unit, kept in km: km for kg, miles for lb", async () => {
    for (const [unit, label, typed, shown, storedKm] of [
      ["kg", "km", "2.5", "2.5 km", 2.5],
      ["lb", "mi", "3.1", "3.1 mi", 4.989],
    ] as const) {
      const { api, session } = setup(unit);
      api.addSessionExercise(session.id, "Rowing_Piece");
      await openAt(api, `/sessions/${session.id}`);
      await fireEvent.changeText(screen.getByLabelText(`Distance (${label}) set 1 Rowing Piece`), typed);
      await press("Log set 1 Rowing Piece");
      expectSetLogs([`1. ${shown} · working`]);
      expect(api.getSession(session.id)?.exercises[0].setLogs[0]).toMatchObject({ measure: "km" });
      expect(api.getSession(session.id)?.exercises[0].setLogs[0].amount).toBeCloseTo(storedKm, 3);
      // Two routers at once warn.
      await screen.unmount();
    }
  });
});

describe("effective load in the Session screen", () => {
  const typeIn = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
  const weigh = (api: AppDataApi, weightKg: number) => api.addWeighIn({ weightKg: kg(weightKg), recordedAt: Date.now() });
  /** The effective load each set's sheet says, in screen order: of the first set being entered of each Exercise, and of the sets recorded. */
  const effectiveLoads = async () => {
    const shown: { entries: string[]; recorded: string[] } = { entries: [], recorded: [] };
    const entered = new Set<string>();
    for (const options of screen.queryAllByRole("button", { name: /^Options set / })) {
      const name = String(options.props.accessibilityLabel).replace(/^Options set \d+ /, "");
      await fireEvent.press(options);
      const load = screen.queryByTestId("effective-load");
      const isLogged = screen.queryByRole("button", { name: /^Delete set / }) !== null;
      const counts = isLogged || !entered.has(name);
      if (!isLogged) entered.add(name);
      if (load && counts)
        shown[isLogged ? "recorded" : "entries"].push(String(load.props.accessibilityLabel).replace("Effective load ", ""));
      await fireEvent.press(screen.getByRole("button", { name: /^Done set / }));
    }
    return shown;
  };
  const open = async (exercises: string[], weightKg: number | null = 80, unit: "kg" | "lb" = "kg") => {
    const { api, session } = setup(unit);
    if (weightKg !== null) weigh(api, weightKg);
    const added = exercises.map((id) => api.addSessionExercise(session.id, id));
    await openAt(api, `/sessions/${session.id}`);
    return { api, session, added };
  };
  const storedLoads = (api: AppDataApi, sessionId: string) =>
    api.getSession(sessionId)!.exercises.flatMap((e) => e.setLogs.map((l) => l.loadKg));

  it("is the body weight plus added load, or less assistance, as typed and once recorded; the Set Log keeps what was entered", async () => {
    const { api, session } = await open(["Dip", "Assisted_Pull-up"]);
    expect(await effectiveLoads()).toEqual({ entries: ["80 kg", "80 kg"], recorded: [] });
    await typeIn("Added load (kg) set 1 Dip", "20");
    await typeIn("Assistance (kg) set 1 Assisted Pull-up", "20");
    expect(await effectiveLoads()).toEqual({ entries: ["100 kg", "60 kg"], recorded: [] });
    await typeIn("Reps set 1 Dip", "10");
    await press("Log set 1 Dip");
    await typeIn("Reps set 1 Assisted Pull-up", "6");
    await press("Log set 1 Assisted Pull-up");
    expect(await effectiveLoads()).toEqual({ entries: ["100 kg", "60 kg"], recorded: ["100 kg", "60 kg"] });
    expectSetLogs(["1. +20 kg × 10 reps · working", "1. −20 kg × 6 reps · working"]);
    expect(storedLoads(api, session.id)).toEqual([20, 20]);
  });

  it("is the body weight itself for an unweighted or unassisted set, which stores no load", async () => {
    const { api, session } = await open(["Dip", "Assisted_Pull-up"]);
    for (const name of ["Dip", "Assisted Pull-up"]) {
      await typeIn(`Reps set 1 ${name}`, "8");
      await press(`Log set 1 ${name}`);
    }
    expect(await effectiveLoads()).toEqual({ entries: ["80 kg", "80 kg"], recorded: ["80 kg", "80 kg"] });
    expect(storedLoads(api, session.id)).toEqual([null, null]);
  });

  it("is not shown without a Weigh-in", async () => {
    await open(["Dip", "Assisted_Pull-up"], null);
    await typeIn("Added load (kg) set 1 Dip", "20");
    await typeIn("Reps set 1 Dip", "10");
    await press("Log set 1 Dip");
    expect(await effectiveLoads()).toEqual({ entries: [], recorded: [] });
    expect(await effectiveLoads()).toEqual({ entries: [], recorded: [] });
  });

  it("is not shown for external weight, time held or distance", async () => {
    await open(["Bench_Press", "Plank", "Rowing_Piece"]);
    await typeIn("Load (kg) set 1 Bench Press", "60");
    await typeIn("Reps set 1 Bench Press", "5");
    await press("Log set 1 Bench Press");
    expect(await effectiveLoads()).toEqual({ entries: [], recorded: [] });
  });

  it("reads in lb, for a load typed in lb", async () => {
    await open(["Dip"], displayToKg(180, "lb"), "lb");
    await typeIn("Added load (lb) set 1 Dip", "25");
    await typeIn("Reps set 1 Dip", "5");
    await press("Log set 1 Dip");
    expect(await effectiveLoads()).toEqual({ entries: ["205 lb"], recorded: ["205 lb"] });
    expect(screen.queryByText(/ kg/)).toBeNull();
  });

  it("never falls below 0 for assistance above the body weight, and is not shown for a load that cannot be recorded", async () => {
    await open(["Assisted_Pull-up"]);
    await typeIn("Assistance (kg) set 1 Assisted Pull-up", "90");
    expect(await effectiveLoads()).toEqual({ entries: ["0 kg"], recorded: [] });
    for (const typed of ["-5", "."]) {
      await typeIn("Assistance (kg) set 1 Assisted Pull-up", typed);
      expect(await effectiveLoads()).toEqual({ entries: [], recorded: [] });
    }
  });

  it("takes up a Weigh-in recorded while the Session is under way", async () => {
    const { api, session } = await open(["Dip"], null);
    expect(await effectiveLoads()).toEqual({ entries: [], recorded: [] });
    await press("Add cardio");
    weigh(api, 81);
    await act(() => router.back());
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expect(await effectiveLoads()).toEqual({ entries: ["81 kg"], recorded: [] });
  });

  it("uses the latest Weigh-in up to the Session's day, as its Session Report will", async () => {
    const day = 86_400_000;
    const now = Date.now();
    const { api } = setup();
    api.discardSession(api.getUnfinishedSession()!.id);
    const clock = jest.spyOn(Date, "now").mockImplementation(() => now - 3 * day);
    api.addWeighIn({ weightKg: kg(70), recordedAt: now - 9 * day });
    api.addWeighIn({ weightKg: kg(75), recordedAt: now - 5 * day });
    const session = api.startSession();
    clock.mockRestore();
    weigh(api, 90);
    api.addSessionExercise(session.id, "Dip");
    await openAt(api, `/sessions/${session.id}`);
    expect(await effectiveLoads()).toEqual({ entries: ["75 kg"], recorded: [] });
    // The newer Weigh-in is there, just not this Session's.
    expect(api.getBodyWeightKg(now)).toBe(90);
  });
});

describe("a unilateral Exercise in the Session screen", () => {
  it("is logged per side: the sides take turns from the left, and each is changeable in the set's sheet", async () => {
    const { api, session } = setup();
    api.addSessionExercise(session.id, "Split_Squat");
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByRole("button", { name: "Options set 1 Split Squat" })).toHaveTextContent("1 L");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Split Squat"), "20");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Split Squat"), "10");
    await press("Log set 1 Split Squat");

    expect(screen.getByRole("button", { name: "Options set 2 Split Squat" })).toHaveTextContent("1 R");
    // The right side has its own reps and load.
    await fireEvent.changeText(screen.getByLabelText("Reps set 2 Split Squat"), "8");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 2 Split Squat"), "22.5");
    await press("Log set 2 Split Squat");

    expectSetLogs(["1. 20 kg × 10 reps · left · working", "2. 22.5 kg × 8 reps · right · working"]);
    await press("Options set 3 Split Squat");
    expect(screen.getByRole("radio", { name: "Left set 3 Split Squat" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "Right set 3 Split Squat" }));
    await press("Done set 3 Split Squat");
    await press("Log set 3 Split Squat");
    expect(api.getSession(session.id)?.exercises[0].setLogs).toMatchObject([
      { side: "left", amount: 10, loadKg: 20 },
      { side: "right", amount: 8, loadKg: 22.5 },
      { side: "right", amount: 8, loadKg: 22.5 },
    ]);
  });

  it("offers no side for an Exercise that is not unilateral", async () => {
    const { api, session } = setup();
    api.addSessionExercise(session.id, "Bench_Press");
    await openAt(api, `/sessions/${session.id}`);
    await press("Options set 1 Bench Press");
    expect(screen.queryByRole("radio", { name: "Left set 1 Bench Press" })).toBeNull();
  });
});

const loaded = (name: string, equipment: EquipmentCategory, unilateral: boolean): BundledExercise => ({
  ...exercise(name, "external", { unilateral }),
  equipment,
  equipmentCategories: [equipment],
});
const idOf = (name: string) => name.replaceAll(" ", "_");
/** One-sided and two-sided Exercises on a bar, on dumbbells and on a machine, with a working load for each pair. */
const WARM_UP_PAIRS = [
  ["Split Squat", "Back Squat", 100],
  ["Single-arm Row", "Dumbbell Row", 40],
  ["Single-leg Press", "Leg Press", 80],
] as const;
const warmUpLibrary = [
  loaded("Split Squat", "barbell", true),
  loaded("Back Squat", "barbell", false),
  loaded("Single-arm Row", "dumbbell", true),
  loaded("Dumbbell Row", "dumbbell", false),
  loaded("Single-leg Press", "machine", true),
  loaded("Leg Press", "machine", false),
];
const commercialGym = (db = openTestDatabase()) => {
  const api = createAppDataApi(db, warmUpLibrary);
  api.createGymProfile(presetSettings("commercial"));
  return api;
};

describe("warm-ups for a unilateral Exercise in the Session screen", () => {
  const start = {
    freestyle: (api: AppDataApi, names: readonly string[]) => {
      const session = api.startSession();
      for (const name of names) api.addSessionExercise(session.id, idOf(name));
      return session;
    },
    "from a Workout Template": (api: AppDataApi, names: readonly string[]) => {
      const program = api.createProgram({ name: "Legs", goalProfile: "Hypertrophy" });
      const template = api.addWorkoutTemplate(program.id, "A");
      for (const name of names) api.addExerciseSlot(template.id, idOf(name));
      return api.startSession({ workoutTemplateId: template.id });
    },
  };

  it.each(["freestyle", "from a Workout Template"] as const)(
    "are suggested and inserted for each side of each step, left then right, in a Session %s",
    async (kind) => {
      for (const [oneSided, twoSided, working] of WARM_UP_PAIRS) {
        const api = commercialGym();
        const session = start[kind](api, [oneSided, twoSided]);
        await openAt(api, `/sessions/${session.id}`);
        for (const name of [oneSided, twoSided]) {
          await chooseExercise("Warm-up", name);
          await fireEvent.changeText(screen.getByLabelText(`Load (kg) set 1 ${name}`), String(working));
          const rows = () => screen.getAllByRole("button", { name: new RegExp(`^Log set \\d+ ${name}$`) }).length;
          const before = rows();
          await press(`Add warm-ups ${name}`);
          const added = rows() - before;
          for (let n = 1; n <= added; n++) await press(`Log set ${n} ${name}`);
        }
        expect(await offers("Warm-up", oneSided)).toBe(true);
        const [oneSidedLogs, twoSidedLogs] = api.getSession(session.id)!.exercises.map((e) => e.setLogs);
        expect(twoSidedLogs.length).toBeGreaterThan(0);
        expect(oneSidedLogs.map((l) => [l.setType, l.side, l.loadKg, l.amount])).toEqual(
          twoSidedLogs.flatMap((l) => (["left", "right"] as const).map((side) => ["warm-up", side, l.loadKg, l.amount])),
        );
        expect(twoSidedLogs.map((l) => l.side)).toEqual(twoSidedLogs.map(() => null));
        // Two routers at once warn.
        await screen.unmount();
      }
    },
  );

  it("are offered and inserted per side for a swapped-in Exercise, and each set shows its side", async () => {
    const api = commercialGym();
    const session = api.startSession();
    const squat = api.addSessionExercise(session.id, "Back_Squat");
    api.swapSessionExercise(squat.id, "Split_Squat");
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Warm-up", "Split Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Split Squat"), "100");
    await press("Add warm-ups Split Squat");
    await press("Log set 1 Split Squat");
    await press("Log set 2 Split Squat");
    const [left, right] = screen.getAllByTestId("set-log");
    expect(left).toHaveAccessibleName("Logged set 1 Split Squat: 20 kg × 10 reps · left · warm-up");
    expect(right).toHaveAccessibleName("Logged set 2 Split Squat: 20 kg × 10 reps · right · warm-up");
  });

  it("are offered, with Left and Right, for an Exercise resumed from before sides were recorded", async () => {
    const db = openTestDatabase({ version: 8 });
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', NULL, 'Freestyle', 1000)`);
    db.run(sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type)
      VALUES ('e1', 's1', 0, 'Split_Squat', 'external')`);
    migrateToLatest(db);
    const api = commercialGym(db);
    await openAt(api, "/sessions/s1");
    await press("Options set 1 Split Squat");
    expect(screen.getByRole("radio", { name: "Left set 1 Split Squat" })).toBeTruthy();
    await press("Done set 1 Split Squat");
    await chooseExercise("Warm-up", "Split Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Split Squat"), "100");
    await press("Add warm-ups Split Squat");
    for (const n of [1, 2, 3, 4]) await press(`Log set ${n} Split Squat`);
    const sides = api.getSession("s1")!.exercises[0].setLogs.map((l) => l.side);
    expect(sides.length).toBeGreaterThan(0);
    expect(sides).toEqual(sides.map((_, i) => (i % 2 === 0 ? "left" : "right")));
  });
});

describe("distances in the Session screen follow the user's unit", () => {
  const setupTemplate = (unit: "kg" | "lb") => {
    const { api, session } = setup(unit);
    api.discardSession(session.id);
    const program = api.createProgram({ name: "Cardio", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Erg");
    api.addExerciseSlot(template.id, "Rowing_Piece");
    return { api, session: api.startSession({ workoutTemplateId: template.id }) };
  };

  it.each([
    ["kg", "km", "1–2 km", 1],
    ["lb", "mi", "0.62–1.24 mi", 1.609344],
  ] as const)(
    "shows the target range and the invalid amount message in the unit for %s, storing km",
    async (unit, label, range, kilometres) => {
      const { api, session } = setupTemplate(unit);
      await openAt(api, `/sessions/${session.id}`);
      expectPlan("Rowing Piece", range);
      const field = screen.getByLabelText(`Distance (${label}) set 1 Rowing Piece`);
      for (const typed of ["0", "-1", "."]) {
        await fireEvent.changeText(field, typed);
        expect(screen.getByText(`${label} must be above 0`)).toBeTruthy();
      }
      await fireEvent.changeText(field, "1");
      await press("Log set 1 Rowing Piece");
      expect(api.getSession(session.id)?.exercises[0].setLogs[0].amount).toBeCloseTo(kilometres, 6);
    },
  );

  it("shows miles for lb in the range a swapped-in distance Exercise takes over, and in an edited short one", async () => {
    const { api, session } = setup("lb");
    api.discardSession(session.id);
    const program = api.createProgram({ name: "Cardio", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Erg");
    api.addExerciseSlot(template.id, "Plank");
    const short = api.addExerciseSlot(template.id, "Rowing_Piece");
    api.updateSetPrescription(short.id, { sets: 4, measure: "km", min: km(0.004), max: km(5), rir: null, restSeconds: 60, loadKg: null });
    const started = api.startSession({ workoutTemplateId: template.id });
    api.swapSessionExercise(started.exercises[0].id, "Rowing_Piece");
    await openAt(api, `/sessions/${started.id}`);
    expect(screen.getAllByRole("button", { name: "Hide sets Rowing Piece" }).map((row) => String(row.props.accessibilityHint))).toEqual([
      expect.stringContaining("3 × 0.62–1.24 mi"),
      expect.stringContaining("4 × <0.01–3.11 mi"),
    ]);
    expect(screen.queryByText(/ km/)).toBeNull();
  });

  it("takes a Cardio Log's duration and distance typed with a decimal comma", async () => {
    const { api, session } = setup("kg");
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    await press("Treadmill");
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Treadmill"), "12,5");
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "2,4");
    await press("Add Cardio Log");
    expect(api.getSession(session.id)!.cardioLogs).toMatchObject([{ durationSeconds: 750, distanceKm: 2.4 }]);
  });

  it("deletes a Cardio Log of the live Session with Undo, and leads to changing it", async () => {
    const { api, session } = setup("kg");
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: null, intensity: "easy" });
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByRole("button", { name: "Edit Treadmill" })).toBeTruthy();
    await press("Delete Treadmill");
    expect(screen.queryByTestId("cardio-log")).toBeNull();
    expect(api.getSession(session.id)!.cardioLogs).toEqual([]);
    await press("Undo");
    expectNames("cardio-log", ["Treadmill · 10 min · easy"]);
  });

  it("logs a distance typed with a decimal comma", async () => {
    const { api, session } = setup("kg");
    api.addSessionExercise(session.id, "Rowing_Piece");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Distance (km) set 1 Rowing Piece"), "1,5");
    await press("Log set 1 Rowing Piece");
    expect(api.getSession(session.id)!.exercises.at(-1)!.setLogs[0].amount).toBe(1.5);
  });

  it("names miles in the message for a Cardio Log distance of 0 when the unit is lb", async () => {
    const { api, session } = setup("lb");
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    await press("Treadmill");
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Treadmill"), "10");
    await fireEvent.changeText(screen.getByLabelText("Distance (mi)"), "0");
    expect(screen.getByText("distance must be above 0 mi")).toBeTruthy();
  });

  it.each([
    ["kg", 0.004, "<0.01 km"],
    ["lb", 0.005, "<0.01 mi"],
  ] as const)("never shows a short distance as zero for %s, on any Set Log or Cardio Log", async (unit, kilometres, shown) => {
    const { api, session } = setup(unit);
    const [, skipped, swapped] = [0, 1, 2].map(() => {
      const added = api.addSessionExercise(session.id, "Rowing_Piece");
      api.recordSetLog(added.id, { setType: "working", measure: "km", amount: km(kilometres), loadKg: null, rir: null });
      return added;
    });
    api.skipSessionExercise(skipped.id);
    api.swapSessionExercise(swapped.id, "Plank");
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 600, distanceKm: km(kilometres), intensity: "easy" });
    await openAt(api, `/sessions/${session.id}`);
    expectSetLogs([`1. ${shown} · working`]);
    expectTexts("not-performed-set-log", [`1. ${shown} · working`, `1. ${shown} · working`]);
    expectNames("cardio-log", [`Treadmill · 10 min · ${shown} · easy`]);
    expect(screen.queryByText(/(^| )0 (km|mi)/)).toBeNull();
  });
});

describe("Cardio Logs in the Session screen", () => {
  it("adds one to a freestyle Session: pick a cardio Exercise, then duration, distance and intensity", async () => {
    const { api, session } = setup();
    await openAt(api, `/sessions/${session.id}`);
    await press("Add cardio");
    // Only cardio Exercises are offered.
    expect(screen.getAllByTestId("cardio-choice").map((tile) => String(tile.props.accessibilityLabel))).toEqual(["Cycling", "Treadmill"]);
    expect(screen.queryByRole("button", { name: "Add Cardio Log" })).toBeNull();
    await press("Treadmill");
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Treadmill"), "25");
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "4.2");
    await fireEvent.press(screen.getByRole("radio", { name: "Vigorous" }));
    await press("Add Cardio Log");

    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expectNames("cardio-log", ["Treadmill · 25 min · 4.2 km · vigorous"]);
    expect(api.getSession(session.id)?.cardioLogs).toMatchObject([
      { exerciseId: "Treadmill", durationSeconds: 1500, distanceKm: 4.2, intensity: "vigorous" },
    ]);
  });

  it("adds one to a Session from a Workout Template, without a distance", async () => {
    const { api } = setup();
    const program = api.createProgram({ name: "Upper", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    api.addExerciseSlot(template.id, "Bench_Press");
    api.discardSession(api.getUnfinishedSession()!.id);
    const followed = api.startSession({ workoutTemplateId: template.id });
    await openAt(api, `/sessions/${followed.id}`);
    await press("Add cardio");
    await press("Cycling");
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Cycling"), "20.5");
    await fireEvent.press(screen.getByRole("radio", { name: "Easy" }));
    await press("Add Cardio Log");
    expectNames("cardio-log", ["Cycling · 20 min 30 s · easy"]);
    expect(api.getSession(followed.id)?.cardioLogs[0]).toMatchObject({ durationSeconds: 1230, distanceKm: null });
  });

  it("takes a distance in miles for lb, stored in km", async () => {
    const { api, session } = setup("lb");
    await openAt(api, `/sessions/${session.id}`);
    await press("Add cardio");
    await press("Treadmill");
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Treadmill"), "30");
    await fireEvent.changeText(screen.getByLabelText("Distance (mi)"), "3");
    await press("Add Cardio Log");
    expectNames("cardio-log", ["Treadmill · 30 min · 3 mi · moderate"]);
    expect(api.getSession(session.id)?.cardioLogs[0].distanceKm).toBeCloseTo(4.828, 3);
  });

  it("will not add one without an Exercise or a duration", async () => {
    const { api, session } = setup();
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    await press("Treadmill");
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Treadmill"), "0");
    expect(screen.getByText("duration must be a whole number of seconds from 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Treadmill"), "10");
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "0");
    expect(screen.getByText("distance must be above 0 km")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "");
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeEnabled();
  });

  it("goes by last time's: its Exercise first, its values filled in", async () => {
    const { api, session } = setup();
    api.addCardioLog(session.id, { exerciseId: "Treadmill", durationSeconds: 1500, distanceKm: km(4.2), intensity: "vigorous" });
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    expect(screen.getAllByTestId("cardio-choice")[0]).toHaveAccessibleName("Treadmill");
    await press("Treadmill");
    expect(screen.getByLabelText("Duration (min) Treadmill")).toHaveDisplayValue("25");
    expect(screen.getByLabelText("Distance (km)")).toHaveDisplayValue("4.2");
    expect(screen.getByRole("radio", { name: "Vigorous" })).toBeChecked();
    // Another one starts from its own.
    await press("Change cardio");
    await press("Cycling");
    expect(screen.getByLabelText("Duration (min) Cycling")).toHaveDisplayValue("");
    expect(screen.getByLabelText("Distance (km)")).toHaveDisplayValue("");
    expect(screen.getByRole("radio", { name: "Moderate" })).toBeChecked();
  });

  it("sets the duration by a press: the usual ones, then five minutes at a time", async () => {
    const { api, session } = setup();
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    await press("Treadmill");
    const duration = () => screen.getByLabelText("Duration (min) Treadmill");
    await press("Increase Duration (min) Treadmill");
    expect(duration()).toHaveDisplayValue("5");
    await fireEvent.press(screen.getByRole("radio", { name: "30 min" }));
    expect(duration()).toHaveDisplayValue("30");
    expect(screen.getByRole("radio", { name: "30 min" })).toBeChecked();
    await press("Increase Duration (min) Treadmill");
    expect(duration()).toHaveDisplayValue("35");
    await fireEvent.changeText(duration(), "22");
    await press("Decrease Duration (min) Treadmill");
    expect(duration()).toHaveDisplayValue("20");
    await fireEvent.changeText(duration(), "3");
    await press("Decrease Duration (min) Treadmill");
    expect(duration()).toHaveDisplayValue("3");
  });

  it("says how each intensity is told, once asked", async () => {
    const { api, session } = setup();
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    await press("Treadmill");
    expect(screen.queryByText(/sing/)).toBeNull();
    await press("About intensity");
    expect(screen.getByText("Moderate: You can talk, but not sing.")).toBeTruthy();
    expect(screen.getByText("Easy: You can talk and sing.")).toBeTruthy();
  });

  it("says when its Session is not there", async () => {
    const { api } = setup();
    await openAt(api, "/sessions/gone/add-cardio");
    expect(screen.getByText("Session not found.")).toBeTruthy();
  });
});
