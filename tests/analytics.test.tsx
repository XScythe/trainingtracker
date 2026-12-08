import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import AnalyticsRoute from "../app/analytics";
import HistoryCompareRoute from "../app/history/compare/[id]";
import HistorySessionRoute from "../app/history/[id]";
import HistoryRoute from "../app/history/index";
import HomeScreen from "../app/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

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
  for (const [loadKg, amount] of sets) api.recordSetLog(first.id, { setType: "working", amount, loadKg, rir: null });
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
      "history/index": HistoryRoute,
      "history/[id]": HistorySessionRoute,
      "history/compare/[id]": HistoryCompareRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const choose = (name: string) => fireEvent.press(screen.getByRole("radio", { name }));
/** The elements with `testID` read exactly these texts, in this order. */
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};
/** The first rows with `testID` read these, in order; the rest read `rest`. */
const expectWeeks = (testID: string, first: string[], rest: (week: string) => string) => {
  const earlier = ["2 Mar", "23 Feb", "16 Feb", "9 Feb", "2 Feb", "26 Jan", "19 Jan", "12 Jan", "5 Jan", "29 Dec", "22 Dec"];
  expectTexts(testID, [...first, ...earlier.slice(first.length - 1).map((day) => rest(`Week of ${day}`))]);
};

describe("analytics", () => {
  it("opens from home on this week's Hard Sets per muscle, untrained muscles at 0, with earlier weeks to choose", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    perform(api, upper.id, THIS_WEEK, [
      [60, 8],
      [60, 8],
      [60, 8],
    ]);
    await openAt(api);
    await press("Analytics");

    expect(screen).toHavePathname("/analytics");
    expect(screen.getByRole("header", { name: "Hard Sets · This week" })).toBeTruthy();
    expectTexts("muscle-hard-sets", ["chest3", "triceps1.5", "biceps0", "lats0"]);
    expect(screen.getByText(/A primary muscle counts 1, a secondary muscle 0\.5/)).toBeTruthy();

    await choose("2 Mar week");
    expect(screen.getByRole("header", { name: "Hard Sets · Week of 2 Mar" })).toBeTruthy();
    expectTexts("muscle-hard-sets", ["chest1", "triceps0.5", "biceps0", "lats0"]);

    await choose("22 Dec week");
    expectTexts("muscle-hard-sets", ["biceps0", "chest0", "lats0", "triceps0"]);
    expect(textProblems()).toEqual([]);
  });

  it("shows total volume, volume per Exercise and cardio minutes for each of the last 12 weeks", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]], 20);
    perform(api, upper.id, THIS_WEEK, [[62.5, 8]]);
    await openAt(api, "/analytics");

    await choose("Volume");
    expectWeeks("week-volume", ["This week500 kg", "Week of 2 Mar480 kg"], (week) => `${week}0 kg`);
    expect(textProblems()).toEqual([]);

    await choose("Per Exercise");
    expect(screen.queryAllByTestId("exercise-week-volume")).toHaveLength(0);
    expect(screen.getByText("980 kg over 12 weeks")).toBeTruthy();
    await press("Bench Press");
    expectWeeks("exercise-week-volume", ["This week500 kg", "Week of 2 Mar480 kg"], (week) => `${week}0 kg`);
    await press("Bench Press");
    expect(screen.queryAllByTestId("exercise-week-volume")).toHaveLength(0);
    expect(textProblems()).toEqual([]);

    await choose("Cardio");
    expectWeeks("week-cardio", ["This week0 min", "Week of 2 Mar20 min"], (week) => `${week}0 min`);
    expect(textProblems()).toEqual([]);
  });

  it("reads volume in lb for a lifter who uses lb", async () => {
    const { api, upper } = setup("lb");
    perform(api, upper.id, THIS_WEEK, [[100, 1]]);
    await openAt(api, "/analytics");
    await choose("Volume");
    expect(screen.getByRole("header", { name: "Total volume per week" })).toBeTruthy();
    expectWeeks("week-volume", ["This week220.5 lb"], (week) => `${week}0 lb`);
  });

  it("keeps counting an Exercise excluded after it was performed", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, THIS_WEEK, [[60, 8]]);
    api.excludeExercise("Bench_Press");
    await openAt(api, "/analytics");
    expect(screen.getByRole("header", { name: "Hard Sets · This week" })).toBeTruthy();
    expectTexts("muscle-hard-sets", ["chest1", "triceps0.5", "biceps0", "lats0"]);
  });

  it("says there is no volume per Exercise before there is any", async () => {
    const { api } = setup();
    await openAt(api, "/analytics");
    await choose("Per Exercise");
    expect(screen.getByText("No volume in the last 12 weeks")).toBeTruthy();
  });
});

describe("comparing Sessions", () => {
  it("is reached from history and puts two Sessions of the same Workout Template side by side", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [
      [60, 8],
      [60, 8],
    ]);
    const second = perform(api, upper.id, THIS_WEEK, [
      [62.5, 6],
      [62.5, 6],
    ]);
    await openAt(api, "/history");
    await press("Open Upper A Mon, 9 Mar 2026");
    await press("Compare Upper A");

    expect(screen).toHavePathname(`/history/compare/${second}`);
    expect(screen.getByTestId("comparison-dates")).toHaveTextContent("Mon, 2 Mar 2026Mon, 9 Mar 2026", { exact: false });
    expect(screen.getByRole("header", { name: "Bench Press" })).toBeTruthy();
    expectTexts("comparison-row", ["Hard Sets22same", "Load60 kg62.5 kgbetter", "Reps1612worse", "Volume960 kg750 kgworse"]);
  });

  it("starts from the Session before and lets another of the same template be chosen, the earlier always first", async () => {
    const { api, upper } = setup();
    const oldest = perform(api, upper.id, LAST_WEEK - 7 * 24 * 60 * MINUTE, [[50, 8]]);
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    perform(api, upper.id, THIS_WEEK, [[55, 8]]);
    await openAt(api, `/history/compare/${oldest}`);

    // The first Session has none before it, so the one after it is shown.
    expect(screen.getByRole("radio", { name: "Mon, 2 Mar 2026", checked: true })).toBeTruthy();
    expectTexts("comparison-row", ["Hard Sets11same", "Load50 kg60 kgbetter", "Reps88same", "Volume400 kg480 kgbetter"]);
    expect(textProblems()).toEqual([]);

    await choose("Mon, 9 Mar 2026");
    expectTexts("comparison-row", ["Hard Sets11same", "Load50 kg55 kgbetter", "Reps88same", "Volume400 kg440 kgbetter"]);
  });

  it("shows a dash and no verdict for an Exercise only one Session performed", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    clock = THIS_WEEK;
    const session = api.startSession({ workoutTemplateId: upper.id });
    const curl = api.addSessionExercise(session.id, "Curl");
    api.recordSetLog(curl.id, { setType: "working", amount: 10, loadKg: 12, rir: null });
    api.finishSession(session.id);
    clock = NOW;
    await openAt(api, `/history/compare/${session.id}`);

    expect(screen.getByRole("header", { name: "Curl" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Bench Press" })).toBeTruthy();
    expectTexts("comparison-row", [
      "Hard Sets–1",
      "Load–12 kg",
      "Reps–10",
      "Volume–120 kg",
      "Hard Sets1–",
      "Load60 kg–",
      "Reps8–",
      "Volume480 kg–",
    ]);
  });

  it("is not offered for a freestyle Session or the only Session of its template", async () => {
    const { api, upper } = setup();
    const only = perform(api, upper.id, LAST_WEEK, [[60, 8]]);
    const freestyle = perform(api, null, THIS_WEEK, [[60, 8]]);
    perform(api, null, THIS_WEEK + 24 * 60 * MINUTE, [[60, 8]]);
    for (const id of [only, freestyle]) {
      const { unmount } = await openAt(api, `/history/${id}`);
      expect(screen.getByRole("button", { name: "Session Report" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Compare/ })).toBeNull();
      await unmount();
    }
    await openAt(api, `/history/compare/${only}`);
    expect(screen.getByText("Nothing to compare with")).toBeTruthy();
  });
});
