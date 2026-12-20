import { Stack } from "expo-router";
import { act, fireEvent, renderRouter, screen, testRouter } from "expo-router/testing-library";
import AnalyticsRoute from "../app/(tabs)/(insights)/analytics";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import SessionReportRoute from "../app/(tabs)/(train)/sessions/[id]/report";
import SettingsRoute from "../app/(tabs)/(train)/settings";
import WorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);

const exercise = (name: string, primaryMuscles: string[]): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
});

/** Wednesday 11 March 2026, noon local. */
const NOW = new Date(2026, 2, 11, 12).getTime();
const DAY = 24 * 60 * 60_000;
let clock = NOW;
beforeEach(() => {
  clock = NOW;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

/** An intermediate with a Hypertrophy Program: Upper A holds 3 sets of Bench Press. */
const setup = ({ chooseGoal = true } = {}) => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press", ["chest"]), exercise("Curl", ["biceps"])]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("home-dumbbells"));
  if (chooseGoal) {
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
  }
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  return { api, program, upper };
};

/** A finished Session of `workoutTemplateId`, started now, with working Bench Press sets of these reps. */
const perform = (api: AppDataApi, workoutTemplateId: string, reps: number[]) => {
  const session = api.startSession({ workoutTemplateId });
  for (const amount of reps)
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(60), rir: null });
  api.finishSession(session.id);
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
      "programs/[id]": EditProgramRoute,
      "workout-templates/[id]/index": WorkoutTemplateRoute,
      "sessions/[id]/report": SessionReportRoute,
      analytics: AnalyticsRoute,
      settings: SettingsRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** The elements with `testID` read exactly these texts, in this order. */
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};
const rest = (muscle: string) => `${muscle}: 0 Hard Sets a week, Hypertrophy target 10–20: add 10`;
const HARD_SET_SOURCE = "Source: Schoenfeld 2017b, Baz-Valle 2022, Pelland 2025";

describe("Insights in the Program Builder", () => {
  it("shows each muscle's projected Hard Sets against the Program's Goal Profile, with what to add", async () => {
    const { api, program } = setup();
    await openAt(api, `/programs/${program.id}`);

    expect(screen.getByRole("header", { name: "Hard Sets per week" })).toBeTruthy();
    expect(screen.getByText("With each Workout Template done once a week.")).toBeTruthy();
    expectTexts("projected-hard-sets", [
      "chest: 3 Hard Sets a week, Hypertrophy target 10–20: add 7",
      ...["lats", "middle back", "shoulders", "biceps", "triceps", "quadriceps", "hamstrings", "glutes", "calves", "abdominals"].map(rest),
    ]);
    expect(screen.getByText(HARD_SET_SOURCE)).toBeTruthy();
    // A new Exercise Slot starts within the rep range and rest: there is nothing else to say about it.
    expect(screen.queryByRole("header", { name: "Insights" })).toBeNull();
    expect(textProblems()).toEqual([]);
  });

  it("follows the Exercise Slots and their rest and rep range as they are edited", async () => {
    const { api, program, upper } = setup();
    await openAt(api, `/programs/${program.id}`);
    await press("Upper A");
    const [slot] = api.listExerciseSlots(upper.id);
    await act(() => api.updateSetPrescription(slot.id, { ...slot, sets: 12, measure: "reps", min: 3, max: 5, restSeconds: 60 }));
    await act(() => testRouter.back());

    expect(screen.getAllByTestId("projected-hard-sets")[0]).toHaveTextContent("chest: 12 Hard Sets a week, Hypertrophy target 10–20", {
      exact: true,
    });
    expect(screen.getByRole("header", { name: "Insights" })).toBeTruthy();
    expectTexts("insight", [
      "Bench Press: 3–5 reps planned, Hypertrophy target 6–15: plan 6–15",
      "Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00",
    ]);
    expect(screen.getByText("Source: Schoenfeld 2017a, Lopez 2021, ACSM 2009")).toBeTruthy();
    expect(screen.getByText("Source: Schoenfeld 2016, ACSM 2009")).toBeTruthy();
  });

  it("leaves a Workout Template waiting to be deleted out of its Hard Sets, and counts it again on Undo", async () => {
    const { api, program } = setup();
    await openAt(api, `/programs/${program.id}`);
    expect(screen.getAllByTestId("projected-hard-sets")[0]).toHaveTextContent("chest: 3 Hard Sets a week", { exact: false });
    await press("More options Upper A");
    await press("Delete Upper A");
    expect(screen.queryByRole("header", { name: "Hard Sets per week" })).toBeNull();
    await press("Undo");
    expect(screen.getAllByTestId("projected-hard-sets")[0]).toHaveTextContent("chest: 3 Hard Sets a week", { exact: false });
  });

  it("follows the Program's Goal Profile once it is saved, not the user's", async () => {
    const { api, program } = setup();
    await openAt(api, `/programs/${program.id}`);
    await press("Goal Profile: Hypertrophy");
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    expect(screen.getAllByTestId("projected-hard-sets")[0]).toHaveTextContent("chest: 3 Hard Sets a week, Strength target 8–14: add 5", {
      exact: true,
    });
  });

  it("shows nothing to judge for a Program without Exercise Slots, and says what is missing without a Training Experience", async () => {
    const { api } = setup();
    const empty = api.createProgram({ name: "Empty", goalProfile: "Strength" });
    await openAt(api, `/programs/${empty.id}`);
    expect(screen.queryByRole("header", { name: "Hard Sets per week" })).toBeNull();

    const unchosen = setup({ chooseGoal: false });
    await screen.unmount();
    await openAt(unchosen.api, `/programs/${unchosen.program.id}`);
    expect(screen.queryByRole("header", { name: "Hard Sets per week" })).toBeNull();
    expect(screen.getByText("Choose your Training Experience in Settings to see Insights.")).toBeTruthy();
  });
});

describe("Insights in the Session Report", () => {
  it("shows what the Session and its week fall short of, with sources", async () => {
    const { api, upper } = setup();
    const id = perform(api, upper.id, [4, 10]);
    await openAt(api, `/sessions/${id}/report`);

    expect(screen.getByRole("header", { name: "Insights" })).toBeTruthy();
    expectTexts("insight", [
      "chest: 2 Hard Sets this week, Hypertrophy target 10–20: add 8",
      "Bench Press: 1 of 2 sets below 6 reps, Hypertrophy target 6–15: aim for 6 reps or more in that set",
      "Cardio: 0 moderate min this week, Hypertrophy target 60–150: add 60",
    ]);
    expect(screen.getByText(HARD_SET_SOURCE)).toBeTruthy();
    expect(screen.getByText("Source: Schumann 2022, Wilson 2012 (editorial)")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("says when there is none, and what is missing without a Goal Profile", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}/report`);
    expect(screen.getByText("No Insights for this Session.")).toBeTruthy();

    await screen.unmount();
    const unchosen = setup({ chooseGoal: false });
    await openAt(unchosen.api, `/sessions/${perform(unchosen.api, unchosen.upper.id, [10])}/report`);
    expect(screen.getByText("Choose your Goal Profile and Training Experience in Settings to see Insights.")).toBeTruthy();
  });
});

describe("Insights on the Analytics screen", () => {
  it("shows this week's Insights above the figures, Trend Weight among them", async () => {
    const { api, upper } = setup();
    api.addWeighIn({ weightKg: kg(99), recordedAt: NOW - 7 * DAY });
    api.addWeighIn({ weightKg: kg(100), recordedAt: NOW });
    perform(api, upper.id, [10, 10]);
    await openAt(api, "/analytics");

    expect(screen.getByRole("header", { name: "Insights this week" })).toBeTruthy();
    const texts = screen.getAllByTestId("insight");
    expect(texts[0]).toHaveTextContent("chest: 2 Hard Sets this week, Hypertrophy target 10–20: add 8", { exact: true });
    expect(screen.getByText("Trend Weight: gaining 1% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.5% less a week")).toBeTruthy();
    // The Trend Weight card names the same sources under its range.
    expect(screen.getAllByText("Source: Iraki 2019, Helms 2023").length).toBeGreaterThan(0);
    expect(screen.getByRole("header", { name: "Hard Sets · This week" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("says there are none before anything is logged this week", async () => {
    const { api } = setup();
    await openAt(api, "/analytics");
    expect(screen.getByText("No Insights this week.")).toBeTruthy();
  });
});

describe("Insights before the Goal Profile and Training Experience are chosen", () => {
  it.each([
    [
      "the Program Builder",
      "Choose your Training Experience in Settings to see Insights.",
      (_: string, programId: string) => `/programs/${programId}`,
    ],
    [
      "the Session Report",
      "Choose your Goal Profile and Training Experience in Settings to see Insights.",
      (id: string) => `/sessions/${id}/report`,
    ],
    ["Analytics", "Choose your Goal Profile and Training Experience in Settings to see Insights.", () => "/analytics"],
  ])("offers Settings on %s, and shows the Insights once they are chosen there", async (_, missing, url) => {
    const { api, program, upper } = setup({ chooseGoal: false });
    await openAt(api, url(perform(api, upper.id, [10]), program.id));
    expect(screen.getByText(missing)).toBeTruthy();

    await press("Open Settings");
    await fireEvent.press(screen.getByRole("radio", { name: "Hypertrophy" }));
    await fireEvent.press(screen.getByRole("radio", { name: /intermediate/i }));
    await act(() => testRouter.back());

    expect(screen.queryByText(missing)).toBeNull();
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
    expect(screen.getAllByText(/chest: \d+ Hard Sets?/).length).toBeGreaterThan(0);
    expect(textProblems()).toEqual([]);
  });

  it("asks only the Session Report and Analytics for a Goal Profile: the Program Builder has the Program's", async () => {
    const { api, program, upper } = setup({ chooseGoal: false });
    api.setTrainingExperience("intermediate");
    await openAt(api, `/programs/${program.id}`);
    expect(screen.getAllByTestId("projected-hard-sets").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();

    await screen.unmount();
    await openAt(api, `/sessions/${perform(api, upper.id, [10])}/report`);
    await press("Open Settings");
    expect(screen.getByRole("header", { name: "Training Experience" })).toBeTruthy();
  });
});
