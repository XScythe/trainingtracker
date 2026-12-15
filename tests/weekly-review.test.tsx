import { Stack } from "expo-router";
import { act, fireEvent, renderRouter, screen, testRouter } from "expo-router/testing-library";
import AnalyticsRoute from "../app/analytics";
import HomeScreen from "../app/index";
import SettingsRoute from "../app/settings";
import WeeklyReviewRoute from "../app/weekly-review";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { measured } from "../src/domain/set-prescription";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);

const exercise = (name: string, primaryMuscles: string[], movementPattern = "horizontal push"): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: [],
  movementPattern: movementPattern as BundledExercise["movementPattern"],
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
});

const at = (month: number, day: number, hour = 18) => new Date(2026, month - 1, day, hour).getTime();
/** Wednesday 11 March 2026, noon: the last completed week is Monday 2 to Sunday 8 March. */
const NOW = at(3, 11, 12);
let clock = NOW;
beforeEach(() => {
  clock = NOW;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

const setup = ({ chooseGoal = true, unit = "kg" }: { chooseGoal?: boolean; unit?: "kg" | "lb" } = {}) => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press", ["chest"]), exercise("Rowing", ["lats"], "cardio")]);
  api.setWeightUnit(unit);
  api.createGymProfile(presetSettings("home-dumbbells"));
  if (chooseGoal) {
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
  }
  return api;
};

/** A finished freestyle Session of Bench Press started at `startedAt`: working sets of [kg, reps, RIR]. */
const perform = (api: AppDataApi, startedAt: number, sets: [number, number, number | null][], cardioMinutes = 0) => {
  clock = startedAt;
  const session = api.startSession({ workoutTemplateId: null });
  const bench = api.addSessionExercise(session.id, "Bench_Press");
  for (const [loadKg, amount, rir] of sets) {
    api.recordSetLog(bench.id, { setType: "working", ...measured("reps", { amount }), loadKg: kg(loadKg), rir });
  }
  if (cardioMinutes > 0) {
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: cardioMinutes * 60, distanceKm: null, intensity: "moderate" });
  }
  clock += 45 * 60_000;
  api.finishSession(session.id);
  clock = NOW;
};

/** Three Sessions of Bench Press, the last in the week reviewed, with no more reps and a falling RIR. */
const stalledAndTired = (api: AppDataApi) => {
  perform(api, at(2, 16), [[60, 8, 3]]);
  perform(api, at(2, 23), [[60, 8, 2]]);
  perform(api, at(3, 2), [[60, 8, 1]], 40);
};

const openAt = async (api: AppDataApi, url = "/") => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    { _layout: Layout, index: HomeScreen, "weekly-review": WeeklyReviewRoute, analytics: AnalyticsRoute, settings: SettingsRoute },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};

describe("the badge on Home", () => {
  it("marks the Weekly Review as new once the last week was trained, and says nothing before", async () => {
    const api = setup();
    await openAt(api);
    expect(screen.getByRole("button", { name: "Weekly Review" })).toBeTruthy();
    expect(screen.queryByText("New")).toBeNull();
  });

  it("shows New on its row, which opens the review of the last week", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api);

    expect(screen.getByText("New")).toBeTruthy();
    await press("Weekly Review, new");
    expect(screen).toHavePathname("/weekly-review");
    expect(screen.getByRole("header", { name: "2 Mar – 8 Mar" })).toBeTruthy();
  });

  it("goes when the review is opened from Analytics instead of Home", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api);
    await press("Analytics");
    await press("Weekly Review");
    await act(() => testRouter.back());
    await act(() => testRouter.back());
    expect(screen.queryByText("New")).toBeNull();
  });

  it("goes once the review has been opened, and comes back with the next week's", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api);
    await press("Weekly Review, new");
    await act(() => testRouter.back());

    expect(screen.queryByText("New")).toBeNull();
    expect(screen.getByRole("button", { name: "Weekly Review" })).toBeTruthy();
  });
});

describe("the Weekly Review screen", () => {
  it("shows the Hard Sets per muscle against the range, the cardio minutes and Trend Weight with its rate", async () => {
    const api = setup();
    perform(
      api,
      at(3, 3),
      [
        [60, 8, null],
        [60, 8, null],
        [60, 8, null],
      ],
      40,
    );
    for (const [weightKg, month, day] of [
      [80, 2, 23],
      [81, 3, 2],
    ] as const) {
      clock = at(month, day, 8);
      api.addWeighIn({ weightKg: kg(weightKg), recordedAt: clock });
    }
    clock = NOW;
    await openAt(api, "/weekly-review");

    expect(screen.getByRole("header", { name: "Hard Sets" })).toBeTruthy();
    expect(screen.getAllByTestId("review-hard-sets")[0]).toHaveTextContent("chestBelow target 10–203", { exact: true });
    expect(screen.getAllByTestId("review-hard-sets")[1]).toHaveTextContent("latsBelow target 10–200", { exact: true });
    expectTexts("review-cardio", ["CardioModerate-equivalent 40 min · target 60–150 min40min"]);
    expectTexts("review-trend", ["Trend Weight+1 kg per week · +1.23%81kg"]);
    expect(textProblems()).toEqual([]);
  });

  it("names the week's Insights as last week's, each with its source", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.getByRole("header", { name: "Insights" })).toBeTruthy();
    expect(screen.getByText("chest: 1 Hard Set last week, Hypertrophy target 10–20: add 9")).toBeTruthy();
    expect(screen.getAllByText("Source: Schoenfeld 2017b, Baz-Valle 2022, Pelland 2025").length).toBeGreaterThan(0);
  });

  it("suggests a Deload with each reason and where it comes from", async () => {
    const api = setup();
    stalledAndTired(api);
    await openAt(api, "/weekly-review");

    expect(screen.getByRole("header", { name: "Deload suggested" })).toBeTruthy();
    expectTexts("deload-reason", [
      "Bench Press: no Estimated 1RM or rep progress in its last 3 Sessions",
      "Bench Press: RIR down from 3 to 1 at the same load over its last 3 Sessions",
    ]);
    expect(screen.getByText("Source: Bell 2023, Zourdos 2016 (editorial)")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("suggests none when the Exercises progress, or there are too few Sessions to tell", async () => {
    const api = setup();
    perform(api, at(2, 16), [[60, 8, null]]);
    perform(api, at(2, 23), [[60, 8, null]]);
    perform(api, at(3, 2), [[62.5, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.queryByRole("header", { name: "Deload suggested" })).toBeNull();
  });

  it("says so when nothing was logged that week, with no figures", async () => {
    const api = setup();
    perform(api, at(3, 10), [[60, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.getByText("Nothing logged 2 Mar – 8 Mar")).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Hard Sets" })).toBeNull();
  });

  it("asks for a Goal Profile and Training Experience, which the ranges come from", async () => {
    const api = setup({ chooseGoal: false });
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.getByText("Choose your Goal Profile and Training Experience in Settings to see the Weekly Review.")).toBeTruthy();
    await press("Open Settings");
    expect(screen).toHavePathname("/settings");
    // It was not seen: the badge stays until the review can be read.
    expect(api.hasNewWeeklyReview()).toBe(true);
  });

  it("shows the Trend Weight in lb for a lifter who uses lb", async () => {
    const api = setup({ unit: "lb" });
    perform(api, at(3, 3), [[60, 8, null]]);
    for (const [weightKg, month, day] of [
      [80, 2, 23],
      [81, 3, 2],
    ] as const) {
      clock = at(month, day, 8);
      api.addWeighIn({ weightKg: kg(weightKg), recordedAt: clock });
    }
    clock = NOW;
    await openAt(api, "/weekly-review");
    expect(screen.getByTestId("review-trend")).toHaveTextContent("Trend Weight+2.2 lb per week · +1.23%178.6lb", { exact: true });
  });

  it("leaves out a Trend Weight with no Weigh-in near the week's end", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.queryAllByTestId("review-trend")).toHaveLength(0);
  });
});

describe("the Weekly Review at the top of Analytics", () => {
  it("shows the Deload suggestion first, and a row that opens the review", async () => {
    const api = setup();
    stalledAndTired(api);
    await openAt(api, "/analytics");

    expect(screen.getByRole("header", { name: "Deload suggested" })).toBeTruthy();
    expectTexts("deload-reason", [
      "Bench Press: no Estimated 1RM or rep progress in its last 3 Sessions",
      "Bench Press: RIR down from 3 to 1 at the same load over its last 3 Sessions",
    ]);
    await press("Weekly Review");
    expect(screen).toHavePathname("/weekly-review");
  });

  it("has no Deload section without a suggestion", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api, "/analytics");
    expect(screen.queryByRole("header", { name: "Deload suggested" })).toBeNull();
    expect(screen.getByRole("button", { name: "Weekly Review" })).toBeTruthy();
  });
});
