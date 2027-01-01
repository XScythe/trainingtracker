import { Stack } from "expo-router";
import { AppState, type AppStateStatus } from "react-native";
import { act, fireEvent, renderRouter, screen, testRouter } from "expo-router/testing-library";
import AnalyticsRoute from "../app/(tabs)/(insights)/analytics";
import HomeScreen from "../app/(tabs)/(train)/index";
import SettingsRoute from "../app/(tabs)/(train)/settings";
import WeeklyReviewRoute from "../app/weekly-review";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase, watchReads } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { measured } from "../src/domain/set-prescription";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";
import { placedText } from "./support/text-layout";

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
  // oxlint-disable-next-line typescript/unbound-method
  jest.mocked(AppState.addEventListener).mockClear();
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

const LIBRARY = [exercise("Bench Press", ["chest"]), exercise("Rowing", ["lats"], "cardio")];

const setup = ({ chooseGoal = true, unit = "kg" }: { chooseGoal?: boolean; unit?: "kg" | "lb" } = {}) => {
  const api = createAppDataApi(openTestDatabase(), LIBRARY);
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

/** The same, as they are read out. */
const expectNames = (testID: string, names: string[]) =>
  expect(screen.queryAllByTestId(testID).map((element) => element.props.accessibilityLabel)).toEqual(names);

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
    expect(screen.getByRole("header", { name: "Last week · 2 Mar – 8 Mar" })).toBeTruthy();
  });

  it("goes when the review is opened from Analytics instead of Home", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api);
    await testRouter.push("/analytics");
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

describe("the rows that lead to the Weekly Review", () => {
  it.each(["/", "/analytics"])("say Last week with the dates, on %s", async (url) => {
    const api = setup();
    await openAt(api, url);
    expect(screen.getByText("Last week · 2 Mar – 8 Mar")).toBeTruthy();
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
    expect(screen.getAllByTestId("review-hard-sets")[0]).toHaveAccessibleName(
      "chest: 3 Hard Sets last week, Hypertrophy target 10–20: add 7",
    );
    // What was not trained is a press away.
    expect(screen.getAllByTestId("review-hard-sets")).toHaveLength(1);
    await press("Show 10 muscles not trained");
    expect(screen.getAllByTestId("review-hard-sets")[1]).toHaveAccessibleName(
      "lats: 0 Hard Sets last week, Hypertrophy target 10–20: add 10",
    );
    expectTexts("review-cardio", ["Total40min"]);
    expect(screen.getByTestId("review-cardio-target")).toHaveAccessibleName("Moderate-equivalent 40 min, target 60–150 min");
    expectTexts("review-trend", ["Trend Weight+1 kg per week · +1.23%81kg"]);
    expect(textProblems()).toEqual([]);
  });

  it("names the week's Insights as last week's, beside the figures they are about", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.getByLabelText("chest: 1 Hard Set last week, Hypertrophy target 10–20: add 9")).toBeTruthy();
  });

  it("suggests a Deload with each reason", async () => {
    const api = setup();
    stalledAndTired(api);
    await openAt(api, "/weekly-review");

    expect(screen.getByRole("header", { name: "Deload suggested" })).toBeTruthy();
    expectNames("deload-reason", [
      "Bench Press: No Estimated 1RM or rep progress in its last 3 Sessions",
      "Bench Press: Reps to spare down from 3 to 1 at the same load and reps over its last 3 Sessions",
    ]);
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
    expect(screen.getByText("Nothing logged")).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Hard Sets" })).toBeNull();
    await fireEvent.press(screen.getByRole("link", { name: "See this week" }));
    expect(screen).toHavePathname("/analytics");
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
    expectNames("deload-reason", [
      "Bench Press: No Estimated 1RM or rep progress in its last 3 Sessions",
      "Bench Press: Reps to spare down from 3 to 1 at the same load and reps over its last 3 Sessions",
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

/** Moves the clock on while a screen is open, which the router's fake timers hold at the time they started. */
const passTime = (time: number) => {
  clock = time;
  jest.setSystemTime(time);
};

/** The app returning to the front, as after hours in the background, told to the screens still listening. */
const comeBack = async () => {
  // oxlint-disable-next-line typescript/unbound-method
  const listen = jest.mocked(AppState.addEventListener);
  for (const [i, [, listener]] of listen.mock.calls.entries()) {
    const subscription = listen.mock.results[i]?.value as { remove: jest.Mock };
    if (subscription.remove.mock.calls.length === 0) await act(async () => (listener as (state: AppStateStatus) => void)("active"));
  }
};

const weighIns = (api: AppDataApi, weights: [number, number, number][]) => {
  for (const [weightKg, month, day] of weights) api.addWeighIn({ weightKg: kg(weightKg), recordedAt: at(month, day, 8) });
};

describe("a week with Weigh-ins and no Session", () => {
  // [title, Weigh-ins, the Trend Weight shown, the Insight shown]
  const cases: [string, [number, number, number][], string, string | null][] = [
    ["one recent Weigh-in", [[80, 3, 3]], "Trend Weight80kg", null],
    [
      "a pair with a rate in the range",
      [
        [80, 2, 23],
        [80.3, 3, 2],
      ],
      "Trend Weight+0.3 kg per week · +0.37%80.3kg",
      null,
    ],
    [
      "a pair with a rate out of the range",
      [
        [80, 2, 23],
        [83, 3, 2],
      ],
      "Trend Weight+3 kg per week · +3.61%83kg",
      "Trend Weight: gaining 3.61% a week, Hypertrophy target gaining 0.25–0.5%: gain 3.11% less a week",
    ],
  ];

  it.each(cases)("%s: shows the Trend Weight and its Insights, and marks the review new", async (_, weights, trend, insight) => {
    const api = setup();
    weighIns(api, weights);
    expect(api.getWeeklyReview()?.insights.map((i) => i.text)).toEqual(insight ? [insight] : []);
    await openAt(api);
    expect(screen.getByText("New")).toBeTruthy();
    await press("Weekly Review, new");

    expect(screen.queryByText("Nothing logged")).toBeNull();
    expectTexts("review-trend", [trend]);
    expect(screen.queryAllByLabelText(insight ?? "No Insight expected")).toHaveLength(insight ? 1 : 0);
    expect(screen.queryByRole("header", { name: "Hard Sets" })).toBeNull();
    expect(textProblems()).toEqual([]);
    await act(() => testRouter.back());
    expect(screen.queryByText("New")).toBeNull();
  });

  it("has nothing to show with only an older Weigh-in, and no badge", async () => {
    const api = setup();
    weighIns(api, [[80, 2, 20]]);
    await openAt(api);
    expect(screen.queryByText("New")).toBeNull();
    await press("Weekly Review");
    expect(screen.getByText("Nothing logged")).toBeTruthy();
    expect(screen.queryAllByTestId("review-trend")).toHaveLength(0);
  });
});

describe("a week without sets or cardio says why there is only body weight", () => {
  const REASON = "No sets or cardio. This week's is next.";

  /** This week was trained, last week was not, and both have Weigh-ins. */
  const trainedThisWeekOnly = () => {
    const api = setup();
    perform(api, at(3, 9), [[60, 8, null]]);
    perform(api, at(3, 10), [[60, 8, null]]);
    weighIns(api, [
      [80, 3, 3],
      [80.3, 3, 10],
    ]);
    return api;
  };

  it("says it is about last week, why there is only body weight, and leads to this week", async () => {
    const api = trainedThisWeekOnly();
    await openAt(api);
    expect(screen.getByText("New")).toBeTruthy();
    await press("Weekly Review, new");

    expect(screen.getByRole("header", { name: "Last week · 2 Mar – 8 Mar" })).toBeTruthy();
    expect(screen.getByText(REASON)).toBeTruthy();
    expectTexts("review-trend", ["Trend Weight80kg"]);
    expect(screen.queryByRole("header", { name: "Hard Sets" })).toBeNull();
    expect(textProblems()).toEqual([]);

    await fireEvent.press(screen.getByRole("link", { name: "See this week" }));
    expect(screen).toHavePathname("/analytics");
    expect(screen.getByRole("header", { name: "Insights this week" })).toBeTruthy();
  });

  it("says nothing of the kind for a trained week", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    await openAt(api, "/weekly-review");
    expect(screen.queryByText(REASON)).toBeNull();
    expect(screen.queryByRole("link", { name: "See this week" })).toBeNull();
  });

  /** Last week's one finished Session, of `sets` Set Logs and `cardio` minutes, and the ids of what it logged. */
  const lastWeekSession = (api: AppDataApi, sets: number, cardio: number) => {
    perform(
      api,
      at(3, 3),
      Array.from({ length: sets }, () => [60, 8, null]),
      cardio,
    );
    const session = api.listSessions()[0];
    return {
      sets: session.exercises.flatMap((e) => e.setLogs.map((log) => () => api.deleteSetLog(log.id))),
      cardio: session.cardioLogs.map((log) => () => api.deleteCardioLog(log.id)),
    };
  };

  it.each([
    ["it had nothing logged", 0, 0, ["sets", "cardio"]],
    ["its last Set Log was deleted", 1, 0, ["sets", "cardio"]],
    ["its last Cardio Log was deleted", 0, 30, ["sets", "cardio"]],
    ["its Set Logs and then its Cardio Log were deleted", 2, 30, ["sets", "cardio"]],
    ["its Cardio Log and then its Set Logs were deleted", 2, 30, ["cardio", "sets"]],
  ] as const)("says nothing false of a finished Session when %s", async (_, sets, cardio, order) => {
    const api = setup();
    const logged = lastWeekSession(api, sets, cardio);
    for (const kind of order) for (const remove of logged[kind]) remove();
    weighIns(api, [[80, 3, 3]]);
    await openAt(api, "/weekly-review");
    expect(api.listSessions()).toHaveLength(1);
    expect(screen.getByText(REASON)).toBeTruthy();
    expect(screen.queryByText(/No Session/)).toBeNull();
  });

  it.each([
    ["in kg", "kg", 0],
    ["in lb", "lb", 0],
    ["after an emptied Session", "kg", 1],
  ] as const)("says why on one line of a 320 dp screen, %s", async (_, unit, emptied) => {
    const api = setup({ unit });
    if (emptied) perform(api, at(3, 3), []);
    weighIns(api, [[80, 3, 3]]);
    await openAt(api, "/weekly-review");
    const reason = placedText(320).find(({ shown }) => shown === REASON);
    expect(reason!.width).toBe(288);
    expect(reason!.line).toBeLessThanOrEqual(reason!.width);
  });

  it("names the longest week's dates on one line of a 320 dp screen", async () => {
    clock = at(10, 7, 12);
    const api = setup();
    await openAt(api, "/weekly-review");
    const heading = placedText(320).find(({ shown }) => shown.startsWith("Last week"));
    expect(heading!.shown).toBe("Last week · 28 Sept – 4 Oct");
    expect(heading!.line).toBeLessThanOrEqual(heading!.width);
  });

  it("does not say it of a week of cardio alone", async () => {
    const api = setup();
    perform(api, at(3, 3), [], 30);
    weighIns(api, [[80, 3, 3]]);
    await openAt(api, "/weekly-review");
    expect(screen.queryByText(REASON)).toBeNull();
    expectTexts("review-cardio", ["Total30min"]);
  });
});

describe("a review opened empty is new once it has something to show", () => {
  it("shows New after a Session started last week is finished, though the empty review was open before", async () => {
    const api = setup();
    clock = at(3, 3);
    const session = api.startSession({ workoutTemplateId: null });
    api.recordSetLog(api.addSessionExercise(session.id, "Bench_Press").id, {
      setType: "working",
      ...measured("reps", { amount: 8 }),
      loadKg: kg(60),
      rir: null,
    });
    clock = NOW;
    await openAt(api);
    await press("Weekly Review");
    expect(screen.getByText("Nothing logged")).toBeTruthy();
    await act(() => testRouter.back());

    api.finishSession(session.id);
    await comeBack();
    expect(screen.getByText("New")).toBeTruthy();
    await press("Weekly Review, new");
    expect(screen.getByRole("header", { name: "Hard Sets" })).toBeTruthy();
  });
});

describe("a screen left in focus over the end of the week", () => {
  it("shows the new week's badge on Home when the app returns to the front", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    perform(api, at(3, 10), [[60, 8, null]]);
    await openAt(api);
    await press("Weekly Review, new");
    await act(() => testRouter.back());
    expect(screen.queryByText("New")).toBeNull();

    passTime(new Date(2026, 2, 16, 8).getTime());
    expect(screen.queryByText("New")).toBeNull();
    await comeBack();
    expect(screen.getByText("New")).toBeTruthy();
  });

  it("reads the week it is then of on the review and on Analytics", async () => {
    const api = setup();
    perform(api, at(3, 3), [[60, 8, null]]);
    perform(api, at(3, 10), [
      [60, 8, null],
      [60, 8, null],
    ]);
    await openAt(api, "/weekly-review");
    expect(screen.getByRole("header", { name: "Last week · 2 Mar – 8 Mar" })).toBeTruthy();
    passTime(new Date(2026, 2, 16, 8).getTime());
    await comeBack();
    expect(screen.getByRole("header", { name: "Last week · 9 Mar – 15 Mar" })).toBeTruthy();
    expect(screen.getAllByTestId("review-hard-sets")[0]).toHaveAccessibleName(
      "chest: 2 Hard Sets last week, Hypertrophy target 10–20: add 8",
    );
  });
});

describe("the Insights of last week", () => {
  /** A week that gives an Insight of each check but rest: reps below the range, Hard Sets low, cardio low, a rate out of range. */
  const richWeek = (api: AppDataApi) => {
    perform(
      api,
      at(3, 3),
      [
        [60, 20, null],
        [60, 20, null],
      ],
      5,
    );
    weighIns(api, [
      [80, 2, 23],
      [83, 3, 2],
    ]);
  };

  it("are all there on the review, whatever they are about", async () => {
    const api = setup();
    richWeek(api);
    const insights = api.getWeeklyReview()?.insights ?? [];
    expect(new Set(insights.map((i) => i.check))).toEqual(new Set(["hard-sets", "reps", "cardio", "trend-weight"]));
    await openAt(api, "/weekly-review");
    await press("Show 10 muscles not trained");
    for (const { text } of insights) expect(screen.getAllByLabelText(text).length).toBeGreaterThan(0);
  });

  it("include the rest, of a Session that followed a Workout Template", async () => {
    const api = setup();
    const program = api.createProgram({ name: "Push", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Push A");
    const slot = api.addExerciseSlot(template.id, "Bench_Press");
    api.updateSetPrescription(slot.id, { sets: 3, ...measured("reps", { min: 6, max: 15 }), rir: null, restSeconds: 30, loadKg: null });
    clock = at(3, 3);
    const session = api.startSession({ workoutTemplateId: template.id });
    const [bench] = session.exercises;
    for (let i = 0; i < 2; i++)
      api.recordSetLog(bench.id, { setType: "working", ...measured("reps", { amount: 8 }), loadKg: kg(60), rir: null });
    api.finishSession(session.id);
    clock = NOW;

    const rest = api.getWeeklyReview()?.insights.find((i) => i.check === "rest");
    expect(rest).toBeDefined();
    await openAt(api, "/weekly-review");
    expect(screen.getAllByLabelText(rest!.text).length).toBeGreaterThan(0);
  });
});

describe("a Hard Set count with an unknown Exercise", () => {
  it("is not said to meet the range, for each row the domain leaves open", async () => {
    const db = openTestDatabase();
    const old = createAppDataApi(db, [...LIBRARY, exercise("Mystery", ["forearms"])]);
    old.createGymProfile(presetSettings("home-dumbbells"));
    old.setGoalProfile("Hypertrophy");
    old.setTrainingExperience("intermediate");
    clock = at(3, 3);
    const session = old.startSession({ workoutTemplateId: null });
    const bench = old.addSessionExercise(session.id, "Bench_Press");
    const mystery = old.addSessionExercise(session.id, "Mystery");
    for (let i = 0; i < 10; i++)
      old.recordSetLog(bench.id, { setType: "working", ...measured("reps", { amount: 8 }), loadKg: kg(60), rir: null });
    old.recordSetLog(mystery.id, { setType: "working", ...measured("reps", { amount: 8 }), loadKg: kg(10), rir: null });
    old.finishSession(session.id);
    clock = NOW;

    const api = createAppDataApi(db, LIBRARY);
    const rows = api.getWeeklyReview()?.hardSets ?? [];
    const open = rows.filter((m) => m.standing === null);
    expect(open.length).toBeGreaterThan(0);
    expect(rows.find((m) => m.muscle === "chest")).toMatchObject({ sets: 10, standing: "within" });

    await openAt(api, "/weekly-review");
    const notTrained = screen.queryByRole("button", { name: /not trained$/ });
    if (notTrained) await fireEvent.press(notTrained);
    const shown = screen.getAllByTestId("review-hard-sets");
    expect(shown).toHaveLength(rows.length);
    const labelled = rows.map((row, i) => ({ ...row, shown: shown[i] }));
    const openRows = labelled.filter((m) => m.standing === null);
    for (const { muscle, shown: row } of openRows) {
      expect(row).toHaveTextContent(/Incomplete: an Exercise is unknown/);
      expect(row?.props.accessibilityLabel).toContain(`${muscle}: `);
      expect(row?.props.accessibilityLabel).toContain("Incomplete: an Exercise is unknown");
    }
    expect(openRows.length).toBe(open.length);
    for (const { shown: row } of labelled.filter((m) => m.standing !== null)) expect(row).not.toHaveTextContent("Incomplete");
    expect(screen.getAllByTestId("review-hard-sets")[0]).toHaveAccessibleName("chest: 10. Target 10–20");
  });
});

describe("opening a screen reads the Sessions once", () => {
  /** Counts how many Sessions' Exercises a screen loads. */
  const counted = () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, LIBRARY);
    api.setWeightUnit("kg");
    api.createGymProfile(presetSettings("home-dumbbells"));
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
    for (let day = 1; day <= 6; day++) perform(api, at(2, day * 3), [[60, 8, null]]);
    perform(api, at(3, 3), [[60, 8, null]]);
    let loads = 0;
    // Rows, not queries: one query reads many Sessions.
    const stop = watchReads(db, "session_exercises", (rows) => (loads += rows));
    return { api, loads: () => loads, stop };
  };

  it("loads only last week's for the badge on Home, once", async () => {
    const { api, loads, stop } = counted();
    // Home also lists past Sessions, all of these few, so the badge is measured against what one read of the list and of the badge cost.
    const cost = (read: () => unknown) => {
      const before = loads();
      read();
      return loads() - before;
    };
    const list = cost(() => api.listSessions());
    const badge = cost(() => api.hasNewWeeklyReview());
    const before = loads();
    await openAt(api);
    const onHome = loads() - before;
    stop();
    expect(screen.getByText("New")).toBeTruthy();
    expect(onHome).toBe(list + badge);
  });

  it("loads each once for the review", async () => {
    const { api, loads, stop } = counted();
    await openAt(api, "/weekly-review");
    stop();
    expect(screen.getByRole("header", { name: "Hard Sets" })).toBeTruthy();
    expect(loads()).toBe(7);
  });

  it("loads each once for Analytics, with the Deload", async () => {
    const { api, loads, stop } = counted();
    await openAt(api, "/analytics");
    stop();
    expect(screen.getByRole("header", { name: "Insights this week" })).toBeTruthy();
    expect(loads()).toBe(7);
  });
});
