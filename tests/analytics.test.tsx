import { router, Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { act, fireEvent, renderRouter, screen, testRouter, within } from "expo-router/testing-library";
import AnalyticsRoute from "../app/(tabs)/(insights)/analytics";
import HistoryCompareRoute from "../app/(tabs)/(train)/history/compare/[id]";
import HistorySessionRoute from "../app/(tabs)/(train)/history/[id]";
import HomeScreen from "../app/(tabs)/(train)/index";
import SessionReportRoute from "../app/(tabs)/(train)/sessions/[id]/report";
import SettingsRoute from "../app/(tabs)/(train)/settings";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";
import { placedText } from "./support/text-layout";
import { kg, km } from "../src/domain/units";
import { LOAD_TYPES, type LoadType } from "../src/domain/exercise-enrichment";
import { LOAD_TYPE_LABELS } from "../src/components/ExerciseEditor";

jest.setTimeout(60000);

const exercise = (name: string, overrides: Partial<BundledExercise> = {}): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps"],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
  ...overrides,
});

/** Monday 2 March 2026, 18:00 local; the tests look from Wednesday of the week after. */
const LAST_WEEK = new Date(2026, 2, 2, 18).getTime();
const THIS_WEEK = new Date(2026, 2, 9, 18).getTime();
const NOW = new Date(2026, 2, 11, 12).getTime();
const MINUTE = 60_000;
let clock = NOW;
beforeEach(() => {
  clock = NOW;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("Bench Press"),
    exercise("Curl", { primaryMuscles: ["biceps"], secondaryMuscles: [] }),
    exercise("Rowing", { primaryMuscles: ["lats"], secondaryMuscles: [], movementPattern: "cardio", loadType: "time" }),
    exercise("Dip", { loadType: "bodyweight", movementPattern: "vertical push" }),
    exercise("Assisted Pull-Up", { loadType: "assisted" }),
    exercise("Plank", { loadType: "time" }),
    exercise("Carry", { loadType: "distance", movementPattern: "cardio" }),
  ]);
  api.setWeightUnit(unit);
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  return { api, upper };
};

/** A finished Session started at `startedAt`: Bench Press working sets of [kg, reps]. */
const perform = (api: AppDataApi, workoutTemplateId: string | null, startedAt: number, sets: [number, number][], cardioMinutes = 0) => {
  clock = startedAt;
  const session = api.startSession({ workoutTemplateId });
  const first = session.exercises[0] ?? api.addSessionExercise(session.id, "Bench_Press");
  for (const [loadKg, amount] of sets)
    api.recordSetLog(first.id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: null });
  if (cardioMinutes > 0) {
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: cardioMinutes * 60, distanceKm: null, intensity: "easy" });
  }
  clock += 50 * MINUTE;
  api.finishSession(session.id);
  clock = NOW;
  return session.id;
};

const openAt = async (api: AppDataApi, url = "/") => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    {
      _layout: Layout,
      index: HomeScreen,
      analytics: AnalyticsRoute,
      settings: SettingsRoute,
      "sessions/[id]/report": SessionReportRoute,
      "history/[id]": HistorySessionRoute,
      "history/compare/[id]": HistoryCompareRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const choose = (name: string) => fireEvent.press(screen.getByRole("radio", { name }));
/** The last weeks, counted in this. */
const chooseWeekly = async (name: "Hard Sets" | "Volume" | "Cardio") => {
  await choose("Weeks");
  await choose(name);
};
/** The elements with `testID` read exactly these texts, in this order. */
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};
/** The same, as they are read out. */
const expectSpoken = (testID: string, names: string[]) =>
  expect(screen.queryAllByTestId(testID).map((element) => element.props.accessibilityLabel)).toEqual(names);
/** The columns with `testID`, from this week back: the first read these, the rest read `rest`. */
const expectWeeks = (testID: string, first: string[], rest: (week: string) => string) => {
  const earlier = ["2 Mar", "23 Feb", "16 Feb", "9 Feb", "2 Feb", "26 Jan", "19 Jan", "12 Jan", "5 Jan", "29 Dec", "22 Dec"];
  // They are drawn oldest first.
  expectSpoken(testID, [...first, ...earlier.slice(first.length - 1).map((day) => rest(`Week of ${day}`))].toReversed());
};

describe("analytics", () => {
  it("shows this week's Hard Sets per muscle, untrained muscles at 0, with earlier weeks to choose", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    perform(api, upper.id, THIS_WEEK, [
      [60, 8],
      [60, 8],
      [60, 8],
    ]);
    await openAt(api, "/analytics");
    await chooseWeekly("Hard Sets");

    expect(screen.getByTestId("week-shown")).toHaveTextContent("This week");
    expectSpoken("muscle-hard-sets", ["chest: 3", "triceps: 1.5", "biceps: 0", "lats: 0"]);
    // How they are counted is behind the info icon.
    expect(screen.queryByText(/A primary muscle counts 1/)).toBeNull();
    await press("About Hard Sets");
    expect(screen.getByText(/A primary muscle counts 1, a secondary muscle 0\.5/)).toBeTruthy();

    await press("Week before");
    expect(screen.getByTestId("week-shown")).toHaveTextContent("Week of 2 Mar");
    expectSpoken("muscle-hard-sets", ["chest: 1", "triceps: 0.5", "biceps: 0", "lats: 0"]);

    for (let week = 0; week < 10; week++) await press("Week before");
    expect(screen.getByRole("button", { name: "Week before" })).toBeDisabled();
    expectSpoken("muscle-hard-sets", ["biceps: 0", "chest: 0", "lats: 0", "triceps: 0"]);
    expect(textProblems()).toEqual([]);
  });

  it("keeps the heaviest load and the most reps of each Exercise, and opens its other Personal Records", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 12]]);
    perform(api, upper.id, THIS_WEEK, [[65, 8]]);
    await openAt(api, "/analytics");
    await press("Records");
    expect(screen.getByRole("header", { name: "March 2026" })).toBeTruthy();
    expectSpoken("exercise-records", [
      "Bench Press. Heaviest load 65 kg for 8 reps, Mon, 9 Mar 2026. Most reps 12 reps with 60 kg, Mon, 2 Mar 2026",
    ]);
    expect(textProblems()).toEqual([]);
    await fireEvent.press(screen.getByTestId("exercise-records"));
    expect(screen.getByTestId("personal-records")).toBeTruthy();
  });

  it("has every view in sight at once, on one line", async () => {
    await openAt(setup().api, "/analytics");
    const names = () => screen.getAllByRole("radio").map((view) => view.props.accessibilityLabel);
    expect(names()).toEqual(["Overview", "Weeks", "Exercises", "Records"]);
    await choose("Weeks");
    expect(names().slice(4)).toEqual(["Hard Sets", "Volume", "Cardio"]);
  });

  it("says that there are no records yet", async () => {
    await openAt(setup().api, "/analytics");
    await choose("Records");
    expect(screen.getByText("No Personal Records yet")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("shows total volume, volume per Exercise and cardio minutes for each of the last 12 weeks", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]], 20);
    perform(api, upper.id, THIS_WEEK, [[62.5, 8]]);
    await openAt(api, "/analytics");

    await chooseWeekly("Volume");
    expectWeeks("week-volume", ["This week: 500 kg", "Week of 2 Mar: 480 kg"], (week) => `${week}: 0 kg`);
    expect(textProblems()).toEqual([]);

    await choose("Exercises");
    expect(screen.queryAllByTestId("exercise-week-volume")).toHaveLength(0);
    expectTexts("exercise-total", ["980"]);
    await press("Bench Press 980 kg over 12 weeks");
    expectWeeks("exercise-week-volume", ["This week: 500 kg", "Week of 2 Mar: 480 kg"], (week) => `${week}: 0 kg`);
    await press("Bench Press 980 kg over 12 weeks");
    expect(screen.queryAllByTestId("exercise-week-volume")).toHaveLength(0);
    expect(textProblems()).toEqual([]);

    await chooseWeekly("Cardio");
    expectWeeks("week-cardio", ["This week: 0 min", "Week of 2 Mar: 20 min"], (week) => `${week}: 0 min`);
    expect(textProblems()).toEqual([]);
  });

  it("shows one week's figure large, and steps through the weeks", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    perform(api, upper.id, THIS_WEEK, [[62.5, 8]]);
    await openAt(api, "/analytics");
    await chooseWeekly("Volume");
    expect(screen.getByTestId("week-shown")).toHaveTextContent("This week");
    expect(screen.getByTestId("week-volume-shown")).toHaveTextContent("500kg");
    expect(screen.getByRole("button", { name: "Week after" })).toBeDisabled();
    await press("Week before");
    expect(screen.getByTestId("week-shown")).toHaveTextContent("Week of 2 Mar");
    expect(screen.getByTestId("week-volume-shown")).toHaveTextContent("480kg");
    await press("Week after");
    expect(screen.getByTestId("week-volume-shown")).toHaveTextContent("500kg");
  });

  it("reads volume in lb for a lifter who uses lb", async () => {
    const { api, upper } = setup("lb");
    perform(api, upper.id, THIS_WEEK, [[100, 1]]);
    await openAt(api, "/analytics");
    await chooseWeekly("Volume");
    expect(screen.getByRole("header", { name: "Total volume per week" })).toBeTruthy();
    expectWeeks("week-volume", ["This week: 220 lb"], (week) => `${week}: 0 lb`);
  });

  it("keeps counting an Exercise excluded after it was performed", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, THIS_WEEK, [[60, 8]]);
    api.excludeExercise("Bench_Press");
    await openAt(api, "/analytics");
    await chooseWeekly("Hard Sets");
    expect(screen.getAllByTestId("muscle-hard-sets")[0]).toHaveAccessibleName("chest: 1");
    expectSpoken("muscle-hard-sets", ["chest: 1", "triceps: 0.5", "biceps: 0", "lats: 0"]);
  });

  it("keeps counting a Custom Exercise deleted after it was performed", async () => {
    const { api } = setup();
    const beltPress = api.createCustomExercise({
      name: "Belt Press",
      movementPattern: "horizontal push",
      primaryMuscles: ["chest"],
      secondaryMuscles: ["triceps"],
      equipment: "machine",
      requiredEquipment: ["machine"],
      loadType: "external",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
    clock = THIS_WEEK;
    const session = api.startSession({ workoutTemplateId: null });
    const added = api.addSessionExercise(session.id, beltPress.id);
    api.recordSetLog(added.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    api.finishSession(session.id);
    clock = NOW;
    api.deleteCustomExercise(beltPress.id);
    await openAt(api, "/analytics");
    await chooseWeekly("Hard Sets");
    expectSpoken("muscle-hard-sets", ["chest: 1", "triceps: 0.5", "biceps: 0", "lats: 0"]);
    await choose("Records");
    // Its Load Type is still known, so there is nothing to tell the row apart from.
    expect(screen.getByText("Belt Press")).toBeTruthy();
  });

  it("says there is nothing per Exercise before there is any", async () => {
    const { api } = setup();
    await openAt(api, "/analytics");
    await choose("Exercises");
    expect(screen.getByText("Nothing to show yet")).toBeTruthy();
  });
});

describe("analytics against the Goal Profile's ranges", () => {
  const chooses = (api: AppDataApi, goal: "Hypertrophy" | "Muscular Endurance") => {
    api.setGoalProfile(goal);
    api.setTrainingExperience("intermediate");
  };

  it("shows each muscle's prime-mover sets against the range, beside its unchanged Hard Sets", async () => {
    const { api, upper } = setup();
    chooses(api, "Hypertrophy");
    perform(api, upper.id, THIS_WEEK, [
      [60, 8],
      [60, 8],
    ]);
    await openAt(api, "/analytics");
    await chooseWeekly("Hard Sets");

    expectSpoken("muscle-hard-sets", [
      "chest: 2. Prime-mover sets: 2 · target 10–20",
      "triceps: 1. Prime-mover sets: 0 · target 10–20",
      "biceps: 0. Prime-mover sets: 0 · target 10–20",
      "lats: 0. Prime-mover sets: 0 · target 10–20",
    ]);
    // What a screen reader hears says the same as the row.
    expect(screen.getByLabelText("triceps: 1. Prime-mover sets: 0 · target 10–20")).toBeTruthy();
    await press("About Hard Sets");
    expect(screen.getByText(/Hypertrophy target: 10–20 prime-mover sets per muscle per week/)).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("shows each week's moderate-equivalent cardio minutes against the range, and the health guideline above it", async () => {
    const { api, upper } = setup();
    chooses(api, "Hypertrophy");
    perform(api, upper.id, THIS_WEEK, [[60, 8]]);
    clock = THIS_WEEK + 60 * MINUTE;
    const session = api.startSession();
    for (const intensity of ["moderate", "vigorous"] as const) {
      api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 20 * 60, distanceKm: null, intensity });
    }
    api.finishSession(session.id);
    clock = NOW;
    await openAt(api, "/analytics");
    await chooseWeekly("Cardio");

    const [lastWeek, thisWeek] = screen.getAllByTestId("week-cardio").slice(-2);
    expect(screen.getByTestId("week-cardio-shown")).toHaveTextContent("60min");
    expect(screen.getByText("40 min done")).toBeTruthy();
    expect(thisWeek).toHaveAccessibleName("This week: 40 min. Moderate-equivalent: 60 min · target 60–150 min");
    expect(lastWeek).toHaveAccessibleName("Week of 2 Mar: 0 min. Moderate-equivalent: 0 min · target 60–150 min");
    await press("About cardio minutes");
    expect(screen.getByText(/Hypertrophy target: 60–150 min of moderate cardio per week/)).toBeTruthy();
    expect(screen.getByText("Health guideline: at least 150 min a week.")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("follows a change of Goal Profile and Training Experience in settings at once", async () => {
    const { api } = setup();
    chooses(api, "Hypertrophy");
    await openAt(api, "/analytics");
    await chooseWeekly("Hard Sets");
    await press("About Hard Sets");
    expect(screen.getByText(/Hypertrophy target: 10–20 prime-mover sets/)).toBeTruthy();

    await act(async () => router.push("/settings"));
    await press("Goal Profile: Hypertrophy");
    await choose("Muscular Endurance");
    await press("Training Experience: Intermediate");
    await choose("Beginner");
    await act(async () => testRouter.back());
    expect(screen.getByText(/Muscular Endurance target: 4–8 prime-mover sets/)).toBeTruthy();
  });

  it("shows no separate health guideline where the range already reaches it", async () => {
    const { api } = setup();
    chooses(api, "Muscular Endurance");
    await openAt(api, "/analytics");
    await chooseWeekly("Cardio");
    await press("About cardio minutes");
    expect(screen.getByText(/Muscular Endurance target: 150–300 min/)).toBeTruthy();
    expect(screen.queryByText(/Health guideline/)).toBeNull();
  });
});

/** The lines of a comparison as they are read out, without the names of the Sessions: "Load: 60 kg, 62.5 kg, better". */
const expectLines = (lines: string[]) =>
  expect(
    screen
      .queryAllByTestId("comparison-row")
      .map((row) =>
        String(row.props.accessibilityLabel).replaceAll(/[A-Z][a-z]{2}, \d+ [A-Z][a-z]+ \d{4}(?: \d\d:\d\d)?(?: \(\d\))? /g, ""),
      ),
  ).toEqual(lines);

describe("comparing Sessions", () => {
  it("is reached from a past Session's Session Report and puts two Sessions of the same Workout Template side by side", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [
      [60, 8],
      [60, 8],
    ]);
    const second = perform(api, upper.id, THIS_WEEK, [
      [62.5, 6],
      [62.5, 6],
    ]);
    await openAt(api);
    await press("Open Upper A Mon, 9 Mar 2026, 2 Hard Sets");
    await press("Compare Upper A");

    expect(screen).toHavePathname(`/history/compare/${second}`);
    expect(screen.getByTestId("comparison-dates")).toHaveTextContent("Mon, 2 Mar 2026Mon, 9 Mar 2026", { exact: true });
    expect(screen.getByRole("header", { name: "Bench Press" })).toBeTruthy();
    expectLines(["Hard Sets: 2, 2, same", "Load: 60 kg, 62.5 kg, better", "Reps: 16, 12, worse", "Volume: 960 kg, 750 kg, worse"]);
  });

  it("starts from the Session before and lets another of the same template be chosen, the earlier always first", async () => {
    const { api, upper } = setup();
    const oldest = perform(api, upper.id, LAST_WEEK - 7 * 24 * 60 * MINUTE, [[50, 8]]);
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    perform(api, upper.id, THIS_WEEK, [[55, 8]]);
    await openAt(api, `/history/compare/${oldest}`);

    // The first Session has none before it, so the one after it is shown.
    expect(screen.getByRole("radio", { name: "Mon, 2 Mar 2026", checked: true })).toBeTruthy();
    expectLines(["Hard Sets: 1, 1, same", "Load: 50 kg, 60 kg, better", "Reps: 8, 8, same", "Volume: 400 kg, 480 kg, better"]);
    expect(textProblems()).toEqual([]);

    await choose("Mon, 9 Mar 2026");
    expectLines(["Hard Sets: 1, 1, same", "Load: 50 kg, 55 kg, better", "Reps: 8, 8, same", "Volume: 400 kg, 440 kg, better"]);
  });

  it("shows a dash and no verdict for an Exercise only one Session performed", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    clock = THIS_WEEK;
    const session = api.startSession({ workoutTemplateId: upper.id });
    const curl = api.addSessionExercise(session.id, "Curl");
    api.recordSetLog(curl.id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(12), rir: null });
    api.finishSession(session.id);
    clock = NOW;
    await openAt(api, `/history/compare/${session.id}`);

    expect(screen.getByRole("header", { name: "Curl" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Bench Press" })).toBeTruthy();
    expectLines([
      "Hard Sets: –, 1",
      "Load: –, 12 kg",
      "Reps: –, 10",
      "Volume: –, 120 kg",
      "Hard Sets: 1, –",
      "Load: 60 kg, –",
      "Reps: 8, –",
      "Volume: 480 kg, –",
    ]);
  });

  it("is not offered for a freestyle Session or the only Session of its template", async () => {
    const { api, upper } = setup();
    const only = perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    const freestyle = perform(api, null, THIS_WEEK, [[60, 8]]);
    perform(api, null, THIS_WEEK + 24 * 60 * MINUTE, [[60, 8]]);
    for (const id of [only, freestyle]) {
      const { unmount } = await openAt(api, `/sessions/${id}/report`);
      expect(screen.getByRole("button", { name: "Edit Session" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Compare/ })).toBeNull();
      await unmount();
    }
    await openAt(api, `/history/compare/${only}`);
    expect(screen.getByText("Nothing to compare with")).toBeTruthy();
  });
});

/** A finished Session of the template started at `startedAt`: one working set of [kg, amount] per Exercise listed. */
const performEach = (api: AppDataApi, workoutTemplateId: string, startedAt: number, sets: [string, number | null, number][]) => {
  clock = startedAt;
  const session = api.startSession({ workoutTemplateId });
  for (const [exerciseId, loadKg, amount] of sets) {
    const performed = session.exercises.find((e) => e.exerciseId === exerciseId) ?? api.addSessionExercise(session.id, exerciseId);
    api.recordSetLog(performed.id, {
      setType: "working",
      ...measured(performed.measure, { amount }),
      loadKg: loadKg === null ? null : kg(loadKg),
      rir: null,
    });
  }
  clock += 20_000;
  api.finishSession(session.id);
  clock = NOW;
  return session.id;
};

/** Opens the comparison of a Session of `earlier` sets with one of `later` sets a week after it. */
const compareSets = async (unit: "kg" | "lb", earlier: [string, number | null, number][], later: [string, number | null, number][]) => {
  const { api, upper } = setup(unit);
  performEach(api, upper.id, LAST_WEEK, earlier);
  const id = performEach(api, upper.id, THIS_WEEK, later);
  await openAt(api, `/history/compare/${id}`);
};

describe("a comparison's verdict against the figures it shows", () => {
  /** One Exercise of every Load Type, each pair differing by less than either unit shows. */
  const smaller: [string, number | null, number][] = [
    ["Bench_Press", 60.01, 1],
    ["Dip", 60.01, 1],
    ["Assisted_Pull-Up", 20.01, 5],
    ["Plank", 10.01, 45],
    ["Carry", null, 0.301],
  ];
  const larger: [string, number | null, number][] = [
    ["Bench_Press", 60.02, 1],
    ["Dip", 60.02, 1],
    ["Assisted_Pull-Up", 20.02, 5],
    ["Plank", 10.02, 45],
    ["Carry", null, 0.304],
  ];

  it.each([
    ["kg", "rising", ["60", "20", "10", "0.3", "km"]],
    ["kg", "falling", ["60", "20", "10", "0.3", "km"]],
    ["lb", "rising", ["132.3", "44.1", "22.1", "0.19", "mi"]],
    ["lb", "falling", ["132.3", "44.1", "22.1", "0.19", "mi"]],
  ] as const)("is a tie for every Load Type's measure that reads the same: %s, %s", async (unit, direction, shown) => {
    const [load, assistance, held, distance, distanceUnit] = shown;
    const volume = String(Math.round(Number(load)));
    await compareSets(unit, ...(direction === "rising" ? ([smaller, larger] as const) : ([larger, smaller] as const)));
    const same = (label: string, value: string, suffix?: string) => {
      const figure = suffix ? `${value} ${suffix}` : value;
      return `${label}: ${figure}, ${figure}, same`;
    };
    expectLines([
      same("Hard Sets", "1"),
      same("Load", load, unit),
      same("Reps", "1"),
      same("Volume", volume, unit),
      same("Hard Sets", "1"),
      same("Added load", load, unit),
      same("Reps", "1"),
      same("Volume", volume, unit),
      same("Hard Sets", "1"),
      same("Assistance", assistance, unit),
      same("Reps", "5"),
      same("Hard Sets", "1"),
      same("Load", held, unit),
      same("Seconds", "45"),
      same("Hard Sets", "1"),
      same("Distance", distance, distanceUnit),
    ]);
    expect(screen.queryAllByLabelText(/(better|worse)$/)).toHaveLength(0);
  });

  it("is a tie for two distances too short to show", async () => {
    await compareSets("kg", [["Carry", null, 0.001]], [["Carry", null, 0.004]]);
    expectLines(["Hard Sets: 1, 1, same", "Distance: <0.01 km, <0.01 km, same"]);
    expect(textProblems()).toEqual([]);
  });

  it("still calls a volume that reads differently better while its load reads the same", async () => {
    await compareSets("kg", [["Bench_Press", 60.01, 20]], [["Bench_Press", 60.04, 20]]);
    expectLines(["Hard Sets: 1, 1, same", "Load: 60 kg, 60 kg, same", "Reps: 20, 20, same", "Volume: 1,200 kg, 1,201 kg, better"]);
    expect(textProblems()).toEqual([]);
  });

  it.each([
    ["better", 60.44, 60.51, "60.4 kg, 60.5 kg", "60 kg, 61 kg"],
    ["worse", 60.51, 60.44, "60.5 kg, 60.4 kg", "61 kg, 60 kg"],
  ])("keeps %s for a load that crosses the shown precision", async (verdict, from, to, shown, volume) => {
    await compareSets("kg", [["Bench_Press", from, 1]], [["Bench_Press", to, 1]]);
    expectLines(["Hard Sets: 1, 1, same", `Load: ${shown}, ${verdict}`, "Reps: 1, 1, same", `Volume: ${volume}, ${verdict}`]);
    expect(textProblems()).toEqual([]);
  });
});

describe("choosing another Session to compare with", () => {
  it("does not read the whole history again", async () => {
    const { api, upper } = setup();
    performEach(api, upper.id, LAST_WEEK - 24 * 60 * MINUTE, [["Bench_Press", 57.5, 8]]);
    performEach(api, upper.id, LAST_WEEK, [["Bench_Press", 60, 8]]);
    const id = performEach(api, upper.id, THIS_WEEK, [["Bench_Press", 62.5, 8]]);
    await openAt(api, `/history/compare/${id}`);
    const list = jest.spyOn(api, "listSessions");
    await fireEvent.press(screen.getAllByRole("radio").at(-1)!);
    expect(list).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("comparison-row")[1]).toHaveAccessibleName(/57\.5 kg, .* 62\.5 kg, better$/);
  });
});

describe("a comparison of bodyweight Exercises", () => {
  const dips = (weighIns: [weightKg: number, recordedAt: number][]) => {
    const { api, upper } = setup();
    for (const [weightKg, recordedAt] of weighIns) api.addWeighIn({ weightKg: kg(weightKg), recordedAt });
    performEach(api, upper.id, LAST_WEEK, [["Dip", 10, 5]]);
    return { api, id: performEach(api, upper.id, THIS_WEEK, [["Dip", 10, 5]]) };
  };
  const volume = () => screen.getAllByTestId("comparison-row").at(-1);

  it("measures each Session with the body weight of its own day, as the Session Report does", async () => {
    const { api, id } = dips([
      [80, LAST_WEEK - MINUTE],
      [82, THIS_WEEK - MINUTE],
    ]);
    await openAt(api, `/history/compare/${id}`);
    expect(volume()).toHaveAccessibleName(/ 450 kg, .* 460 kg, better$/);
  });

  it("counts the added load alone when the body weight of either day is unknown", async () => {
    const { api, id } = dips([[82, THIS_WEEK - MINUTE]]);
    await openAt(api, `/history/compare/${id}`);
    expect(volume()).toHaveAccessibleName(/ 50 kg, .* 50 kg, same$/);
  });
});

describe("naming the Sessions of a comparison", () => {
  const at = (hours: number, minutes = 0, seconds = 0) => new Date(2026, 2, 9, hours, minutes, seconds).getTime();
  const DAY = "Mon, 9 Mar 2026";
  const bench = (api: AppDataApi, templateId: string, startedAt: number, loadKg: number) =>
    performEach(api, templateId, startedAt, [["Bench_Press", loadKg, 8]]);
  /** The column headings and what the load row says aloud, between the Sessions named. */
  const expectNames = (earlier: string, later: string, loads: [number, number]) => {
    expect(screen.getByRole("header", { name: "Upper A" })).toBeTruthy();
    expectTexts("comparison-dates", [`${earlier}${later}`]);
    const verdict = loads[1] > loads[0] ? "better" : "worse";
    expect(screen.getByLabelText(`Load: ${earlier} ${loads[0]} kg, ${later} ${loads[1]} kg, ${verdict}`)).toBeTruthy();
  };
  const chips = () => screen.getAllByRole("radio").map((chip) => chip.props.accessibilityLabel as string);

  it.each(["earlier", "later"])("tells two Sessions of one day apart by their times, opened from the %s one", async (from) => {
    const { api, upper } = setup();
    const morning = bench(api, upper.id, at(7), 60);
    const evening = bench(api, upper.id, at(18), 65);
    await openAt(api, `/history/compare/${from === "earlier" ? morning : evening}`);
    // The columns name the only other one.
    expect(screen.queryByRole("radio")).toBeNull();
    expectNames(`${DAY} 07:00`, `${DAY} 18:00`, [60, 65]);
  });

  it.each([
    ["earliest", 0, ["18:00", "12:00"], ["07:00", "12:00"], [60, 62.5]],
    ["latest", 2, ["12:00", "07:00"], ["12:00", "18:00"], [62.5, 65]],
  ] as const)("tells three Sessions of one day apart, opened from the %s one", async (_, opened, offered, [earlier, later], loads) => {
    const { api, upper } = setup();
    const ids = [bench(api, upper.id, at(7), 60), bench(api, upper.id, at(12), 62.5), bench(api, upper.id, at(18), 65)];
    await openAt(api, `/history/compare/${ids[opened]}`);
    expect(chips()).toEqual(offered.map((time) => `${DAY} ${time}`));
    expectNames(`${DAY} ${earlier}`, `${DAY} ${later}`, [...loads]);
  });

  it("numbers Sessions started within one minute, and only those", async () => {
    const { api, upper } = setup();
    bench(api, upper.id, at(7), 60);
    bench(api, upper.id, at(7, 0, 30), 62.5);
    const evening = bench(api, upper.id, at(18), 65);
    await openAt(api, `/history/compare/${evening}`);
    expect(chips()).toEqual([`${DAY} 07:00 (2)`, `${DAY} 07:00 (1)`]);
    expectNames(`${DAY} 07:00 (2)`, `${DAY} 18:00`, [62.5, 65]);
    await choose(`${DAY} 07:00 (1)`);
    expectNames(`${DAY} 07:00 (1)`, `${DAY} 18:00`, [60, 65]);
  });

  it("gives a time only to the Sessions that share a day", async () => {
    const { api, upper } = setup();
    bench(api, upper.id, LAST_WEEK, 60);
    bench(api, upper.id, at(7), 62.5);
    const evening = bench(api, upper.id, at(18), 65);
    await openAt(api, `/history/compare/${evening}`);
    expect(chips()).toEqual([`${DAY} 07:00`, "Mon, 2 Mar 2026"]);
    await choose("Mon, 2 Mar 2026");
    expectNames("Mon, 2 Mar 2026", `${DAY} 18:00`, [60, 65]);
  });
});

describe("a comparison on a compact screen", () => {
  const heavy = (scale: number): [string, number | null, number][] => [
    ["Bench_Press", 250.25 * scale, 200],
    ["Dip", 100.5 * scale, 100],
    ["Assisted_Pull-Up", 88.5 * scale, 100],
    ["Plank", 100.5 * scale, 3600],
    ["Carry", null, 42.195 * scale],
  ];
  const widths = [320, 360];

  /** Every word fits its box, and both Sessions' figures stand in the columns of their headings. */
  const expectReadable = (width: number) => {
    const texts = placedText(width);
    expect(texts.filter((t) => t.needs > t.width).map((t) => `"${t.shown}" needs ${t.needs} of ${t.width} dp`)).toEqual([]);
    const columns = texts.filter((t) => t.testID === "comparison-dates").map((t) => [t.left, t.width]);
    expect(columns).toHaveLength(2);
    for (const [column, [left, columnWidth]] of columns.entries()) {
      const cells = texts.filter((t) => t.testID === ["comparison-earlier", "comparison-later"][column]);
      expect(cells.length).toBeGreaterThan(0);
      // A number and its unit are each measured against the whole cell, which is what they have once wrapped.
      expect(cells.filter((c) => c.left !== left || c.width !== columnWidth)).toEqual([]);
      expect(columnWidth).toBeGreaterThanOrEqual(80);
    }
  };

  it.each(["kg", "lb"] as const)("keeps every measure of every Load Type readable and in column, in %s", async (unit) => {
    await compareSets(unit, heavy(1), heavy(0.5));
    for (const label of ["Hard Sets", "Load", "Added load", "Assistance", "Reps", "Seconds", "Distance", "Volume"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    for (const width of widths) expectReadable(width);
  });

  it("keeps dashes, distances too short to show and numbered same-minute names readable", async () => {
    const { api, upper } = setup("lb");
    const first = performEach(api, upper.id, new Date(2026, 8, 30, 23, 59).getTime(), [["Carry", null, 0.001]]);
    performEach(api, upper.id, new Date(2026, 8, 30, 23, 59, 30).getTime(), [["Dip", 5, 8]]);
    await openAt(api, `/history/compare/${first}`);
    expect(screen.getAllByText("Wed, 30 Sept 2026 23:59 (1)", { exact: false }).length).toBeGreaterThan(0);
    for (const width of widths) expectReadable(width);
  });
});

describe("the numbers of the analytics and comparison screens", () => {
  /** Each element with `testID` draws every number as the numeric primitive does: display font, tabular, at its size. */
  const expectNumeric = (testID: string, values: string[], size = "text-title") => {
    const elements = screen.getAllByTestId(testID);
    expect(elements.length).toBeGreaterThanOrEqual(values.length);
    for (const [i, value] of values.entries()) {
      const number = within(elements[i]).getByText(value);
      expect(number).toHaveStyle({ fontVariant: ["tabular-nums"] });
      expect(String(number.props.className).split(" ")).toEqual(expect.arrayContaining(["font-display", size]));
    }
  };

  it.each(["kg", "lb"] as const)("are numeric displays in every analytics view, in %s", async (unit) => {
    const { api, upper } = setup(unit);
    clock = THIS_WEEK;
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 10, loadKg: kg(100), rir: null });
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 20 * 60 + 30, distanceKm: null, intensity: "easy" });
    api.finishSession(session.id);
    clock = NOW;
    const volume = unit === "kg" ? "1,000" : "2,205";
    await openAt(api, "/analytics");

    await chooseWeekly("Hard Sets");
    expectNumeric("muscle-hard-sets", ["1", "0.5", "0"], "text-row");
    await chooseWeekly("Volume");
    expectNumeric("week-volume-shown", [volume]);
    await choose("Exercises");
    expectNumeric("exercise-total", [volume], "text-heading");
    expect(screen.getByRole("button", { name: `Bench Press ${volume} ${unit} over 12 weeks` })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /^Bench Press/ }));
    expectNumeric("exercise-week-volume-shown", [volume]);
    await chooseWeekly("Cardio");
    expectNumeric("week-cardio-shown", ["20 min 30 s"]);
    expect(screen.getByLabelText("This week: 20 min 30 s")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("are numeric displays in both columns of every measure of a comparison, dashes included", async () => {
    await compareSets(
      "kg",
      [
        ["Carry", null, 0.001],
        ["Plank", 10, 45],
      ],
      [["Bench_Press", 60, 8]],
    );
    expectNumeric("comparison-earlier", ["–", "–", "–", "–", "1", "<0.01", "1", "10", "45"], "text-row");
    expectNumeric("comparison-later", ["1", "60", "8", "480", "–", "–", "–", "–", "–"], "text-row");
    expect(textProblems()).toEqual([]);
  });
});

describe("analytics on a compact screen", () => {
  it.each(["kg", "lb"] as const)("keeps every view's labels and large numbers readable, in %s", async (unit) => {
    const { api, upper } = setup(unit);
    clock = THIS_WEEK;
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (let i = 0; i < 10; i += 1) {
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 100, loadKg: kg(250.25), rir: null });
    }
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 999 * 60 + 59, distanceKm: null, intensity: "easy" });
    api.finishSession(session.id);
    clock = NOW;
    await openAt(api, "/analytics");
    const expectReadable = () => {
      const texts = placedText(320);
      expect(texts.length).toBeGreaterThan(0);
      expect(texts.filter((t) => t.needs > t.width).map((t) => `"${t.shown}" needs ${t.needs} of ${t.width} dp`)).toEqual([]);
    };

    expectReadable();
    await chooseWeekly("Volume");
    expectReadable();
    await choose("Exercises");
    await fireEvent.press(screen.getByRole("button", { name: /^Bench Press/ }));
    expectReadable();
    await chooseWeekly("Cardio");
    expectReadable();
    await choose("Records");
    expectReadable();
  });
});

describe("analytics progress per Exercise, whatever the volume", () => {
  const DAY = 86_400_000;
  const OLD = NOW - 200 * DAY;

  /** A finished freestyle Session at `at` with one Set Log, or one Cardio Log distance, of `exerciseId`. */
  const logged = (
    api: AppDataApi,
    exerciseId: string,
    set: { measure: "reps" | "seconds" | "km"; amount: number; loadKg: number | null; setType?: "working" | "warm-up" | "drop" } | "cardio",
    at = THIS_WEEK,
  ) => {
    clock = at;
    const session = api.startSession({ workoutTemplateId: null });
    if (set === "cardio") api.addCardioLog(session.id, { exerciseId, durationSeconds: 600, distanceKm: km(2), intensity: "moderate" });
    else {
      const performed = api.addSessionExercise(session.id, exerciseId);
      api.recordSetLog(performed.id, {
        setType: set.setType ?? "working",
        ...measured(set.measure, { amount: set.amount }),
        loadKg: set.loadKg === null ? null : kg(set.loadKg),
        rir: null,
      });
    }
    api.finishSession(session.id);
    clock = NOW;
  };
  const insights = async (api: AppDataApi) => {
    await openAt(api, "/analytics");
    await choose("Exercises");
  };
  const records = () => within(screen.getByTestId("personal-records"));

  type Logged = Parameters<typeof logged>[2];
  const reps = (amount: number, loadKg: number | null): Logged => ({ measure: "reps", amount, loadKg });

  // Every case the volume per Exercise has no row for, and what its Personal Records say.
  it.each([
    ["an external set at 0 kg", "Curl", reps(8, 0), THIS_WEEK, "0 kg"],
    ["an unweighted bodyweight set", "Dip", reps(10, null), THIS_WEEK, "10 reps"],
    ["a bodyweight set with 0 kg added", "Dip", reps(9, 0), THIS_WEEK, "9 reps"],
    ["an assisted set", "Assisted Pull-Up", reps(6, 20), THIS_WEEK, "Least assistance"],
    ["an assisted set with no assistance", "Assisted Pull-Up", reps(4, 0), THIS_WEEK, "4 reps"],
    ["a timed hold", "Plank", { measure: "seconds", amount: 45, loadKg: null }, THIS_WEEK, "Longest hold"],
    ["a loaded timed hold", "Plank", { measure: "seconds", amount: 30, loadKg: 10 }, THIS_WEEK, "Longest hold"],
    ["a distance set", "Carry", { measure: "km", amount: 0.4, loadKg: null }, THIS_WEEK, "Longest distance"],
    ["a Cardio Log distance", "Carry", "cardio", THIS_WEEK, "Longest distance"],
    ["an external set older than 12 weeks", "Curl", reps(8, 20), OLD, "Heaviest load"],
    ["an added load older than 12 weeks", "Dip", reps(5, 10), OLD, "Heaviest added load"],
    ["a timed hold older than 12 weeks", "Plank", { measure: "seconds", amount: 20, loadKg: null }, OLD, "Longest hold"],
    ["a Cardio Log distance older than 12 weeks", "Carry", "cardio", OLD, "Longest distance"],
    ["a drop set alone", "Plank", { measure: "seconds", amount: 15, loadKg: null, setType: "drop" }, THIS_WEEK, "Longest hold"],
  ] as const)("shows the progress of %s", async (_case, name, set, at, shown) => {
    const { api } = setup();
    logged(api, name.replaceAll(" ", "_"), set as Logged, at);
    await insights(api);
    expect(screen.queryByTestId("personal-records")).toBeNull();
    await press(`${name} no volume in the last 12 weeks`);
    expect(records().getByText(shown)).toBeTruthy();
    // No week has volume to list.
    expect(screen.queryAllByTestId("exercise-week-volume")).toHaveLength(0);
  });

  it("shows the Estimated 1RM of external sets older than 12 weeks", async () => {
    const { api } = setup();
    logged(api, "Curl", reps(8, 20), OLD);
    await insights(api);
    await press("Curl no volume in the last 12 weeks");
    expect(within(screen.getByTestId("estimated-one-rep-max")).getByTestId("one-rep-max-chart")).toBeTruthy();
  });

  it("lists the Exercises with volume first, most first, then the rest by name, an Excluded one among them", async () => {
    const { api } = setup();
    logged(api, "Plank", { measure: "seconds", amount: 45, loadKg: null });
    logged(api, "Curl", reps(8, 10));
    logged(api, "Dip", reps(10, null));
    logged(api, "Bench_Press", reps(8, 60));
    api.excludeExercise("Plank");
    await insights(api);
    // Without a Goal Profile the Insights offer an "Open Settings" button first, and the Weekly Review row sits above them; the
    // Exercises are the rest.
    const buttons = screen.getAllByRole("button").map((b) => b.props.accessibilityLabel);
    expect(buttons.filter((label) => label !== "Open Settings" && label !== "Weekly Review")).toEqual([
      "Bench Press 480 kg over 12 weeks",
      "Curl 80 kg over 12 weeks",
      "Dip no volume in the last 12 weeks",
      "Plank no volume in the last 12 weeks",
    ]);
    await press("Plank no volume in the last 12 weeks");
    expect(textProblems()).toEqual([]);
  });

  it("has no row for an Exercise with nothing to show: a warm-up only", async () => {
    const { api } = setup();
    logged(api, "Curl", { measure: "reps", amount: 10, loadKg: 5, setType: "warm-up" });
    await insights(api);
    expect(screen.queryByRole("button", { name: /Curl/ })).toBeNull();
    expect(screen.getByText("Nothing to show yet")).toBeTruthy();
  });

  // Each kind stays separate and is shown as logged: an opened row is of one Load Type from top to bottom.
  const kinds = {
    external: { loadType: "external", set: reps(8, 60), label: "External load", shown: "Heaviest load" },
    bodyweight: { loadType: "bodyweight", set: reps(10, 10), label: "Bodyweight", shown: "Heaviest added load" },
    assisted: { loadType: "assisted", set: reps(6, 20), label: "Assisted", shown: "Least assistance" },
    time: { loadType: "time", set: { measure: "seconds", amount: 45, loadKg: null }, label: "Time", shown: "Longest hold" },
    distance: { loadType: "distance", set: { measure: "km", amount: 0.4, loadKg: null }, label: "Distance", shown: "Longest distance" },
  } as const;
  const changes = LOAD_TYPES.flatMap((was) => LOAD_TYPES.filter((now) => now !== was).map((now) => [was, now] as const));

  const becomes = (api: AppDataApi, id: string, loadType: LoadType) => api.updateExercise(id, { ...api.getExercise(id)!, loadType });
  const rowOf = (loadType: LoadType) => screen.getByRole("button", { name: new RegExp(`^Curl · ${LOAD_TYPE_LABELS[loadType]}`) });
  /** The load records and hold and distance records on show, by their labels. */
  const recordLabels = () =>
    Object.values(kinds)
      .map((k) => k.shown)
      .filter((label) => records().queryByText(label) !== null);

  it.each(changes)("opens a row logged as %s as that, though the Exercise is now %s", async (was, now) => {
    const { api } = setup();
    becomes(api, "Curl", was);
    logged(api, "Curl", kinds[was].set);
    becomes(api, "Curl", now);
    await insights(api);
    await fireEvent.press(rowOf(was));
    expect(recordLabels()).toEqual([kinds[was].shown]);
    expect(screen.queryByText("No Personal Records yet")).toBeNull();
  });

  it.each(changes)("keeps a row of each kind apart, logged as %s and then as %s", async (was, now) => {
    const { api } = setup();
    becomes(api, "Curl", was);
    logged(api, "Curl", kinds[was].set, LAST_WEEK);
    becomes(api, "Curl", now);
    logged(api, "Curl", kinds[now].set);
    await insights(api);
    for (const kind of [was, now]) {
      await fireEvent.press(rowOf(kind));
      expect(recordLabels()).toEqual([kinds[kind].shown]);
      await fireEvent.press(rowOf(kind));
    }
  });
});
