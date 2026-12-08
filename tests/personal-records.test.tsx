import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import ExerciseDetailRoute from "../app/exercises/[id]";
import SessionRoute from "../app/sessions/[id]/index";
import SessionReportRoute from "../app/sessions/[id]/report";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { renderedText } from "./support/rendered-text";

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
  for (const [loadKg, amount, setType = "working"] of sets) api.recordSetLog(row.id, { setType, amount, loadKg, rir: null });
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

const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};

describe("the Session Report's new Personal Records", () => {
  it("lists, on finishing a Session with a heavier set, the records it set in the accent color", async () => {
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
    await fireEvent.press(screen.getByRole("button", { name: "Finish Session" }));

    expect(screen).toHavePathname(`/sessions/${id}/report`);
    expect(screen.getByRole("header", { name: "Personal Records" })).toBeTruthy();
    expectTexts("personal-record", [
      "Heaviest load: 62.5 kg, was 60 kg",
      "Estimated 1RM: 79.2 kg, was 76 kg",
      "Session volume: 500 kg, was 480 kg",
    ]);
    const records = renderedText().filter(({ shown }) => shown.includes(", was "));
    expect(records.map(({ color }) => color)).toEqual(["accent", "accent", "accent"]);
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
    expectTexts("personal-record", ["Most reps at 88.2 lb: 9 reps, was 8"]);
  });

  it("lists a longer hold and a longer distance", async () => {
    const api = setup();
    const run = (plank: number, km: number) => {
      const session = api.startSession();
      api.recordSetLog(api.addSessionExercise(session.id, "Plank").id, { setType: "working", amount: plank, loadKg: null, rir: null });
      api.recordSetLog(api.addSessionExercise(session.id, "Run").id, { setType: "working", amount: km, loadKg: null, rir: null });
      api.finishSession(session.id);
      clock += DAY;
      return session.id;
    };
    run(45, 2);
    const id = run(60, 2.5);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen).toHavePathname(`/sessions/${id}/report`);
    expectTexts("personal-record", ["Longest hold: 60 s, was 45 s", "Longest distance: 2.5 km, was 2 km"]);
  });

  it("has no Personal Records section for a tie or a first Session", async () => {
    const api = setup();
    const first = perform(api, "Bench_Press", [[60, 8]]);
    const tie = perform(api, "Bench_Press", [[60, 8]]);
    for (const id of [first, tie]) {
      const view = await openAt(api, `/sessions/${id}/report`);
      expect(screen.getByTestId("report-hard-sets")).toHaveTextContent("Hard Sets: 1");
      expect(screen.queryByText("Personal Records")).toBeNull();
      await view.unmount();
    }
  });

  it("follows an edit of the Set Logs", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[60, 8]]);
    const id = perform(api, "Bench_Press", [[70, 8]]);
    api.updateSetLog(api.getSession(id)!.exercises[0].setLogs[0].id, { setType: "working", amount: 8, loadKg: 55, rir: null });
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

  it("says there are none before the Exercise was performed", async () => {
    const api = setup();
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("None yet: they come from the Hard Sets of finished Sessions.")).toBeTruthy();
    expect(screen.queryByTestId("estimated-one-rep-max")).toBeNull();
  });

  it("says why there is no Estimated 1RM from sets above 12 reps", async () => {
    const api = setup();
    perform(api, "Bench_Press", [[40, 15]]);
    await openAt(api, "/exercises/Bench_Press");
    expect(screen.getByText("None yet: it needs a Hard Set of 12 reps or fewer.")).toBeTruthy();
    expect(screen.queryByTestId("one-rep-max-chart")).toBeNull();
  });

  it("shows a bodyweight Exercise's added load and reps, and that the rest needs the body weight", async () => {
    const api = setup();
    perform(api, "Dip", [
      [null, 10],
      [10, 6],
    ]);
    await openAt(api, "/exercises/Dip");
    expect(screen.getByText("Needs your body weight, which is not known.")).toBeTruthy();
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
