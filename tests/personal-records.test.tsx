import { Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import ExerciseDetailRoute from "../app/(tabs)/(train)/exercises/[id]";
import SessionRoute from "../app/(tabs)/(train)/sessions/[id]/index";
import SessionReportRoute from "../app/(tabs)/(train)/sessions/[id]/report";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";
import { kg, km } from "../src/domain/units";
import { finishSession } from "./support/set-table";

jest.setTimeout(60000);

const exercise = (name: string, loadType: LoadType = "external"): BundledExercise => ({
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
});

const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("Bench Press"),
    exercise("Dip", "bodyweight"),
    exercise("Plank", "time"),
    exercise("Run", "distance"),
  ]);
  api.setWeightUnit(unit);
  api.createGymProfile(presetSettings("home-dumbbells"));
  return api;
};

const DAY = 86_400_000;
let clock = Date.UTC(2026, 2, 2, 18);
beforeEach(() => {
  clock = Date.UTC(2026, 2, 2, 18);
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

type Logged = [loadKg: number | null, amount: number, setType?: "warm-up" | "working"];

/** A freestyle Session on its own day with these sets of one Exercise; left unfinished with `finish: false`. */
const perform = (api: AppDataApi, exerciseId: string, sets: Logged[], { finish = true } = {}) => {
  const session = api.startSession();
  const row = api.addSessionExercise(session.id, exerciseId);
  for (const [loadKg, amount, setType = "working"] of sets)
    api.recordSetLog(row.id, { setType, ...measured(row.measure, { amount }), loadKg: loadKg === null ? null : kg(loadKg), rir: null });
  if (finish) api.finishSession(session.id);
  clock += DAY;
  return session.id;
};

const openAt = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    {
      _layout: Layout,
      "exercises/[id]": ExerciseDetailRoute,
      "sessions/[id]/index": SessionRoute,
      "sessions/[id]/report": SessionReportRoute,
    },
    { initialUrl: url },
  );
};

/** The new Personal Records, as they are read out. */
const expectRecords = (records: string[]) =>
  expect(screen.queryAllByTestId("personal-record").map((record) => record.props.accessibilityLabel)).toEqual(records);

const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};

describe("the Session Report's new Personal Records", () => {
  it("lists, on finishing a Session with a heavier set, the records it set beside what they beat", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8]]);
    const id = perform(
      api,
      "Bench_Press",
      [
        [100, 5, "warm-up"],
        [62.5, 8],
      ],
      { finish: false },
    );
    await openAt(api, `/sessions/${id}`);
    await finishSession();

    expect(screen).toHavePathname(`/sessions/${id}/report`);
    expect(screen.getByRole("header", { name: "3 Personal Records" })).toBeTruthy();
    expectRecords(["Heaviest load: 62.5 kg, was 60 kg", "Estimated 1RM: 79.2 kg, was 76 kg", "Session volume: 500 kg, was 480 kg"]);
    expect(screen.getAllByTestId("personal-record")[0]).toHaveTextContent("Heaviest load62.5 kgwas 60 kg", { exact: true });
    expect(textProblems()).toEqual([]);
  });

  it("lists more reps at a load, in the user's unit", async () => {
    const api = setup("lb");
    perform(api, "Bench_Press", [
      [50, 5],
      [40, 8],
    ]);
    const id = perform(api, "Bench_Press", [[40, 9]]);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen).toHavePathname(`/sessions/${id}/report`);
    expectRecords(["Most reps at 88.2 lb: 9 reps, was 8"]);
  });

  it("lists a longer hold and a longer distance", async () => {
    const api = setup();
    const run = (plank: number, kilometres: number) => {
      const session = api.startSession();
      api.recordSetLog(api.addSessionExercise(session.id, "Plank").id, {
        setType: "working",
        measure: "seconds",
        amount: plank,
        loadKg: null,
        rir: null,
      });
      api.recordSetLog(api.addSessionExercise(session.id, "Run").id, {
        setType: "working",
        measure: "km",
        amount: km(kilometres),
        loadKg: null,
        rir: null,
      });
      api.finishSession(session.id);
      clock += DAY;
      return session.id;
    };
    run(45, 2);
    const id = run(60, 2.5);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen).toHavePathname(`/sessions/${id}/report`);
    expectRecords(["Longest hold: 60 s, was 45 s", "Longest distance: 2.5 km, was 2 km"]);
  });

  it("has no Personal Records section for a tie or a first Session", async () => {
    const api = setup();
    const first = perform(api, "Bench_Press", [[60, 8]]);
    const tie = perform(api, "Bench_Press", [[60, 8]]);
    for (const id of [first, tie]) {
      const view = await openAt(api, `/sessions/${id}/report`);
      expect(screen.getByTestId("report-hard-sets")).toHaveAccessibleName("Hard Sets 1");
      expect(screen.queryByTestId("report-personal-records")).toBeNull();
      await view.unmount();
    }
  });

  it("shows the first of many, and the rest once asked for", async () => {
    const api = setup();
    const both = (loadKg: number) => {
      const session = api.startSession();
      for (const id of ["Bench_Press", "Dip"])
        api.recordSetLog(api.addSessionExercise(session.id, id).id, {
          setType: "working",
          measure: "reps",
          amount: 8,
          loadKg: kg(loadKg),
          rir: null,
        });
      api.finishSession(session.id);
      clock += DAY;
      return session.id;
    };
    api.addWeighIn({ weightKg: kg(80), recordedAt: clock - DAY });
    both(20);
    const id = both(25);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.getByRole("header", { name: "6 Personal Records" })).toBeTruthy();
    expect(screen.getAllByTestId("personal-record")).toHaveLength(4);
    await fireEvent.press(screen.getByRole("button", { name: "Show all 6 Personal Records" }));
    expect(screen.getAllByTestId("personal-record")).toHaveLength(6);
  });

  it("follows an edit of the Set Logs", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8]]);
    const id = perform(api, "Bench_Press", [[70, 8]]);
    api.updateSetLog(api.getSession(id)!.exercises[0].setLogs[0].id, {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(55),
      rir: null,
    });
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.queryAllByTestId("personal-record")).toHaveLength(0);
  });
});

describe("the Exercise detail screen", () => {
  it("charts the Estimated 1RM of each Session and shows the Personal Records", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8]]);
    perform(api, "Bench_Press", [
      [100, 5, "warm-up"],
      [70, 3],
      [50, 20],
    ]);
    await openAt(api, "/exercises/Bench_Press");

    expectTexts("chart-datum", ["2 Mar: 76", "3 Mar: 77"]);
    expect(
      screen.getByLabelText("Estimated 1RM chart: 2 Sessions from Mon, 2 Mar 2026 to Tue, 3 Mar 2026, first 76 kg, latest 77 kg"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Heaviest load 70 kg")).toBeTruthy();
    expect(screen.getByLabelText("Estimated 1RM 77 kg")).toBeTruthy();
    expect(screen.getByLabelText("Session volume 1210 kg")).toBeTruthy();
    expect(screen.getByTestId("personal-records")).toHaveTextContent(/Most reps at each load.*70 kg3 reps.*60 kg8 reps.*50 kg20 reps/);
  });

  it("lists the heaviest loads, and every load once asked for", async () => {
    const api = setup();
    perform(
      api,
      "Bench_Press",
      [70, 65, 60, 55, 50, 45, 40].map((load, i): Logged => [load, 3 + i]),
    );
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByLabelText("50 kg: 7 reps")).toBeTruthy();
    expect(screen.queryByLabelText("40 kg: 9 reps")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Show all 7 loads" }));
    expect(screen.getByLabelText("40 kg: 9 reps")).toBeTruthy();
  });

  it("says there are none before the Exercise was performed", async () => {
    const api = setup();
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("No Personal Records yet")).toBeTruthy();
    expect(screen.getByText("They come from the Hard Sets of finished Sessions.")).toBeTruthy();
    expect(screen.queryByTestId("estimated-one-rep-max")).toBeNull();
  });

  it("says why there is no Estimated 1RM from sets above 12 reps", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[40, 15]]);
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("No Estimated 1RM yet")).toBeTruthy();
    expect(screen.getByText("It needs a Hard Set of 12 reps or fewer.")).toBeTruthy();
    expect(screen.queryByTestId("one-rep-max-chart")).toBeNull();
  });

  it("shows a bodyweight Exercise's added load and reps, and that the rest needs the body weight", async () => {
    const api = setup();
    perform(api, "Dip", [
      [null, 10],
      [10, 6],
    ]);
    await openAt(api, "/exercises/Dip");
    expect(screen.getByText("No Estimated 1RM yet")).toBeTruthy();
    expect(screen.getByText("It needs your body weight, which is not known.")).toBeTruthy();
    expect(screen.getByLabelText("Heaviest added load 10 kg")).toBeTruthy();
    expect(screen.getByTestId("personal-records")).toHaveTextContent(/\+10 kg6 reps.*\+0 kg10 reps/);
    expect(screen.queryByLabelText(/^Session volume/)).toBeNull();
  });

  it.each([
    ["Plank", 45, "Longest hold 45 s"],
    ["Run", 2.5, "Longest distance 2.5 km"],
  ])("shows the record of %s and no Estimated 1RM", async (id, amount, label) => {
    const api = setup();
    perform(api, id, [[null, amount]]);
    await openAt(api, `/exercises/${id}`);
    expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByTestId("estimated-one-rep-max")).toBeNull();
  });

  it("keeps sets logged before the Load Type changed out of the records and the chart, and says so", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8]]);
    api.updateExercise("Bench_Press", { ...api.getExercise("Bench_Press")!, loadType: "time" });
    perform(api, "Bench_Press", [[null, 30]]);
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByLabelText("Longest hold 30 s")).toBeTruthy();
    expect(screen.queryByLabelText(/^Heaviest load/)).toBeNull();
    expect(screen.getByText("Sets logged as External weight are not counted here. History shows them as logged.")).toBeTruthy();
  });
});

describe("an Exercise with no Estimated 1RM or records", () => {
  it.each(["Plank", "Run", "Dip"])("shows the empty state for the Personal Records of %s before it was performed", async (id) => {
    const api = setup();
    await openAt(api, `/exercises/${id}`);
    expect(screen.getByText("No Personal Records yet")).toBeTruthy();
  });

  it("shows the empty state when the only sets are warm-ups", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8, "warm-up"]]);
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("No Personal Records yet")).toBeTruthy();
    expect(screen.queryByTestId("estimated-one-rep-max")).toBeNull();
  });

  it.each([
    ["8 reps", [[0, 8]]],
    ["a single rep", [[0, 1]]],
    [
      "12 reps beside a loaded set above 12",
      [
        [0, 12],
        [40, 15],
      ],
    ],
  ] as [string, Logged[]][])("says a load is missing, not fewer reps, after 0 kg for %s", async (_name, sets) => {
    const api = setup();
    perform(api, "Bench_Press", sets);
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("No Estimated 1RM yet")).toBeTruthy();
    expect(screen.getByText("It needs a Hard Set of 12 reps or fewer with a load above 0.")).toBeTruthy();
  });

  it("shows a volume of 0 for external weight at 0 kg, and a later load beats it", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[0, 8]]);
    const view = await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByLabelText("Session volume 0 kg")).toBeTruthy();
    await view.unmount();

    const id = perform(api, "Bench_Press", [[2.5, 8]]);
    await openAt(api, `/sessions/${id}/report`);
    expectRecords(["Heaviest load: 2.5 kg, was 0 kg", "Session volume: 20 kg, was 0 kg"]);
  });
});

describe("the Estimated 1RM chart's caption", () => {
  it("says what the one dot is, with no line to explain", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8]]);
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("The dot is one Session's highest Estimated 1RM (kg) from its Hard Sets of 12 reps or fewer.")).toBeTruthy();
    expect(screen.queryByText(/line/)).toBeNull();
  });

  it.each([
    [2, "kg"],
    [3, "kg"],
    [2, "lb"],
  ] as const)("says what each dot and the line are for %i Sessions in %s", async (sessions, unit) => {
    const api = setup(unit);
    for (let i = 0; i < sessions; i++) perform(api, "Bench_Press", [[60 + i, 8]]);
    await openAt(api, "/exercises/Bench_Press");
    expect(
      screen.getByText(
        `Each dot is one Session's highest Estimated 1RM (${unit}) from its Hard Sets of 12 reps or fewer. The line joins them from the oldest Session to the latest.`,
      ),
    ).toBeTruthy();
  });
});

describe("a distance recorded with Add cardio", () => {
  const withBundled = () => {
    const api = createAppDataApi(openTestDatabase());
    api.setWeightUnit("kg");
    api.createGymProfile(presetSettings("commercial"));
    return api;
  };
  const cardio = (api: AppDataApi, exerciseId: string, distanceKm: number | null) => {
    const session = api.startSession();
    api.addCardioLog(session.id, {
      exerciseId,
      durationSeconds: 600,
      distanceKm: distanceKm === null ? null : km(distanceKm),
      intensity: "easy",
    });
    api.finishSession(session.id);
    clock += DAY;
    return session.id;
  };
  const distanceExercises = createAppDataApi(openTestDatabase())
    .listExercises({})
    .filter((e) => e.loadType === "distance")
    .map((e) => [e.id, e.name] as const);

  it("is swept over the bundled distance Exercises", () => {
    expect(distanceExercises.length).toBeGreaterThanOrEqual(11);
  });

  it.each(distanceExercises)("is a Personal Record of %s on its detail and in the Session Report", async (id, name) => {
    const api = withBundled();
    cardio(api, id, 1);
    const second = cardio(api, id, 2);
    const report = await openAt(api, `/sessions/${second}/report`);
    expectRecords(["Longest distance: 2 km, was 1 km"]);
    expect(screen.getByTestId("report-personal-records")).toHaveTextContent(new RegExp(name.replaceAll(/[()]/g, ".")));
    await report.unmount();

    await openAt(api, `/exercises/${id}`);
    expect(screen.getByLabelText("Longest distance 2 km")).toBeTruthy();
  });

  it("is one entry with the Session's distance sets of the Exercise, the longest of both", async () => {
    const api = withBundled();
    cardio(api, "Rowing_Stationary", 1);
    const session = api.startSession();
    const row = api.addSessionExercise(session.id, "Rowing_Stationary");
    api.recordSetLog(row.id, { setType: "working", measure: "km", amount: km(1.5), loadKg: null, rir: null });
    api.addCardioLog(session.id, { exerciseId: "Rowing_Stationary", durationSeconds: 600, distanceKm: km(3), intensity: "easy" });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}/report`);
    expect(screen).toHavePathname(`/sessions/${session.id}/report`);
    expectRecords(["Longest distance: 3 km, was 1 km"]);
  });

  it("is no record without a distance, and the empty state names Cardio Logs", async () => {
    const api = withBundled();
    const id = cardio(api, "Bicycling", null);
    const report = await openAt(api, `/sessions/${id}/report`);
    expect(screen.queryByTestId("report-personal-records")).toBeNull();
    await report.unmount();

    await openAt(api, "/exercises/Bicycling");
    expect(screen.getByText("No Personal Records yet")).toBeTruthy();
    expect(screen.getByText("They come from the Hard Sets and Cardio Log distances of finished Sessions.")).toBeTruthy();
  });
});
