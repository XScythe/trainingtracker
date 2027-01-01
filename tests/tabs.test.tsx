// test-inputs: app
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import fs from "node:fs";
import path from "node:path";
import { ScrollView } from "react-native";
import { createAppDataApi, type AppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";
import { finishSession } from "./support/set-table";

// The whole app as expo-router lays it out: the three tabs, their stacks and every route's header.

jest.setTimeout(120000);

const mockDatabase = { current: undefined as unknown };
jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: () => Promise.resolve(), hideAsync: () => Promise.resolve() }));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => ({ success: true }) }));
jest.mock("../src/data/client", () => ({ openAppDatabase: () => mockDatabase.current }));
jest.mock("react-native-view-shot", () => ({
  captureScreen: async () => "file:///cache/shot.png",
  captureRef: async () => "file:///v.png",
}));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "9.8.7", nativeBuildVersion: "42" }));
// The charts draw with Skia on a native canvas; their screens are what is asserted here.
jest.mock("@shopify/react-native-skia", () => ({ useFont: () => ({}) }));
jest.mock("victory-native", () => ({ CartesianChart: () => null, Line: () => null, Scatter: () => null }));
jest.mock("../src/components/exercisePhoto", () => ({ pickExercisePhoto: async () => null }));

const app = path.join(__dirname, "..", "app");

/** A bundled Exercise: the app's root layout reads the bundled library. */
const BENCH = "Barbell_Bench_Press_-_Medium_Grip";
const BENCH_NAME = "Barbell Bench Press - Medium Grip";
const ROWING = "Rowing_Stationary";

const DAY = 86_400_000;
const NOW = new Date(2026, 2, 11, 12).getTime();
let clock = NOW;

/** Past onboarding, with an active Program (Push A) and a Gym Profile. */
const setup = () => {
  const database = openTestDatabase();
  const api = createAppDataApi(database);
  api.setWeightUnit("kg");
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("intermediate");
  const gym = api.createGymProfile({ ...presetSettings("commercial"), name: "Garage" });
  const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
  const template = api.addWorkoutTemplate(program.id, "Push A");
  api.addExerciseSlot(template.id, BENCH);
  mockDatabase.current = database;
  return { api, gym, program, template };
};

/** A finished Session of Push A, `daysAgo`, with one working set of the Bench Press. */
const perform = (api: AppDataApi, workoutTemplateId: string, daysAgo = 1, loadKg = 60) => {
  clock = NOW - daysAgo * DAY;
  const session = api.startSession({ workoutTemplateId });
  api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(loadKg), rir: null });
  api.finishSession(session.id);
  clock = NOW;
  return session.id;
};

beforeEach(() => {
  clock = NOW;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

/** Lets navigation and effects settle under the router's fake timers. */
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(500);
  });

const open = async (url = "/") => {
  const rendered = await renderRouter(app, { initialUrl: url });
  await settle();
  return rendered;
};
const goBack = async () => {
  await act(async () => router.back());
  await settle();
};

const press = async (name: string | RegExp, role: "button" | "link" | "radio" = "button") => {
  // Screens under the focused one stay mounted: the one on top is drawn last.
  await fireEvent.press(screen.getAllByRole(role, { name }).at(-1)!);
  await settle();
};
const tab = async (name: "Train" | "Body" | "Insights") => {
  await fireEvent.press(screen.getByTestId(`tab-${name.toLowerCase()}`));
  await settle();
};
/**
 * The title of the header on show. The stacks keep the screens and tabs underneath mounted but hidden from a screen reader, which
 * the queries pass over.
 */
const headerTitle = () =>
  // internals-ok: the title of each stacked header in turn, as a value to compare; no query gives it.
  screen.queryAllByTestId("screen-header").map((header) => within(header).getByRole("header").props.children as string);

describe("the three tabs", () => {
  it("opens on Train, with Body and Insights beside it", async () => {
    setup();
    const shown = await open();
    expect(shown.getPathname()).toBe("/");
    expect(headerTitle()).toEqual(["Train"]);
    for (const name of ["Train", "Body", "Insights"])
      expect(screen.getByTestId(`tab-${name.toLowerCase()}`)).toHaveTextContent(new RegExp(name));

    await tab("Body");
    expect(shown.getPathname()).toBe("/body-weight");
    expect(headerTitle()).toEqual(["Body"]);
    await tab("Insights");
    expect(shown.getPathname()).toBe("/analytics");
    expect(headerTitle()).toEqual(["Insights"]);
    await tab("Train");
    expect(shown.getPathname()).toBe("/");
  });

  /** A Weigh-in of last week and no Session in it, so that the review leads to this week. */
  const untrainedLastWeek = () => {
    const { api, template } = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: NOW - 7 * DAY });
    perform(api, template.id, 1);
  };
  const seeThisWeekFromTrain = async () => {
    await tab("Train");
    await press(/^Weekly Review/);
    await press("See this week", "link");
  };
  const insightsShown = () => screen.queryByRole("header", { name: "Insights this week" }) !== null;

  it("goes from the Weekly Review to this week's Insights, though Insights was never opened", async () => {
    untrainedLastWeek();
    const shown = await open();
    await seeThisWeekFromTrain();

    expect(shown.getPathname()).toBe("/analytics");
    expect(headerTitle()).toEqual(["Insights"]);
    expect(insightsShown()).toBe(true);
  });

  it("goes to this week's Insights each time it is asked, whatever view Insights was left on", async () => {
    untrainedLastWeek();
    const shown = await open();
    await tab("Insights");
    for (let time = 0; time < 2; time++) {
      await press("Records", "radio");
      await seeThisWeekFromTrain();
      expect(shown.getPathname()).toBe("/analytics");
      expect(insightsShown()).toBe(true);
    }
    // What was asked for once does not hold the screen there.
    await press("Records", "radio");
    await tab("Train");
    await tab("Insights");
    expect(insightsShown()).toBe(false);
  });

  /** Which scrolls went back to the top: Jest lays nothing out, so the offset itself is not there to read. */
  const watchScrolls = () => {
    const scroll = jest.spyOn(ScrollView.prototype, "scrollTo");
    scroll.mockClear();
    return () =>
      scroll.mock.calls.filter(([to], i) => {
        const of = scroll.mock.contexts[i] as unknown as { props: { testID?: string } };
        return of.props.testID === "screen-body" && (to as unknown as { y?: number }).y === 0;
      }).length;
  };

  it.each([
    ["from Train, Insights left scrolled on the Overview", "Overview", "Train", true],
    ["from Train, Insights left scrolled on Records", "Records", "Train", true],
    ["from Insights' own row", "Overview", "Insights", true],
    ["from Insights' own row, with nothing logged last week", "Overview", "Insights", false],
  ] as const)("shows the top of this week's Insights %s", async (_, view, from, weighed) => {
    if (weighed) untrainedLastWeek();
    else setup();
    await open();
    await tab("Insights");
    await press(view, "radio");
    await fireEvent.scroll(screen.getByTestId("screen-body"), {
      // Too short a screen for the bars to leave: they are one for the whole app, and Jest's outlive each test's views.
      nativeEvent: {
        contentOffset: { x: 0, y: 60 },
        contentSize: { width: 320, height: 700 },
        layoutMeasurement: { width: 320, height: 640 },
      },
    });
    if (from === "Train") await tab("Train");
    const scrolledToTop = watchScrolls();
    for (let time = 1; time <= 2; time++) {
      await press(/^Weekly Review/);
      await press("See this week", "link");
      expect(insightsShown()).toBe(true);
      expect(scrolledToTop()).toBe(time);
      if (from === "Train") await tab("Train");
    }
  });

  it("shows the Next Up with one Start button, and past Sessions newest first, each opening its Session Report", async () => {
    const { api, template } = setup();
    perform(api, template.id, 3);
    const later = perform(api, template.id, 1);
    const shown = await open();

    expect(screen.getByTestId("next-up")).toHaveTextContent("Push A");
    expect(screen.getByRole("button", { name: "Start Push A" })).toBeTruthy();
    const sessions = screen.getAllByTestId("history-session");
    expect(sessions).toHaveLength(2);
    expect(sessions[0]).toHaveAccessibleName(/10 Mar 2026/);
    expect(sessions[1]).toHaveAccessibleName(/8 Mar 2026/);

    await fireEvent.press(sessions[0]);
    await settle();
    expect(shown.getPathname()).toBe(`/sessions/${later}/report`);
  });

  it("says the day under a tab's name, and not on the screens it opens", async () => {
    setup();
    await open();
    const today = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(Date.now());
    expect(within(screen.getAllByTestId("screen-header").at(-1)!).getByText(today)).toBeTruthy();
    await press("Settings");
    expect(within(screen.getAllByTestId("screen-header").at(-1)!).queryByText(today)).toBeNull();
  });

  it("opens Settings from the gear, and Programs from the header", async () => {
    setup();
    const shown = await open();
    await press("Settings");
    expect(shown.getPathname()).toBe("/settings");
    await goBack();
    await press("Programs");
    expect(shown.getPathname()).toBe("/programs");
  });
});

describe("every screen from the tabs, in at most one header action and one row", () => {
  it.each([
    ["Gym Profiles", "/gym-profiles"],
    [/^Backup and export/, "/backup"],
    ["Import from Lyfta", "/import"],
    ["Exercise Mappings", "/exercise-mappings"],
    ["Report a bug", "/report-bug"],
  ])("Settings leads to %s", async (row, route) => {
    setup();
    const shown = await open();
    await press("Settings");
    await press(row);
    expect(shown.getPathname()).toBe(route);
  });

  it("Programs leads to the Exercise library, and a Program's own screen does not", async () => {
    const { program } = setup();
    const shown = await open();
    await press("Programs");
    expect(shown.getPathname()).toBe("/programs");
    await press("Exercise library");
    expect(shown.getPathname()).toBe("/exercises");
    // Its header makes a new one.
    await press("New Custom Exercise");
    expect(shown.getPathname()).toBe("/exercises/new");
    await goBack();
    await goBack();
    await press(`${program.name}, active`);
    expect(shown.getPathname()).toBe(`/programs/${program.id}`);
    expect(within(screen.getAllByTestId("screen-body").at(-1)!).queryByRole("button", { name: "Exercise library" })).toBeNull();
  });

  it("a past Session's Session Report leads to editing it and to comparing it", async () => {
    const { api, template } = setup();
    perform(api, template.id, 3);
    const id = perform(api, template.id, 1, 65);
    const shown = await open();
    await fireEvent.press(screen.getAllByTestId("history-session")[0]);
    await settle();
    await press("Compare Push A");
    expect(shown.getPathname()).toBe(`/history/compare/${id}`);
    await goBack();
    await press("Edit Session");
    expect(shown.getPathname()).toBe(`/history/${id}`);
    // Back on the Session Report, it reports what is now saved.
    await press(`Delete set 1 ${BENCH_NAME}`);
    await goBack();
    await settle();
    expect(screen.getByTestId("report-hard-sets")).toHaveTextContent(/0/);
  });

  it("deleting a past Session returns to Train, without it", async () => {
    const { api, template } = setup();
    perform(api, template.id);
    const shown = await open();
    await fireEvent.press(screen.getByTestId("history-session"));
    await settle();
    await press("Edit Session");
    await press("Delete Session");
    await press("Delete Session Push A");
    expect(shown.getPathname()).toBe("/");
    expect(screen.queryByTestId("history-session")).toBeNull();
  });

  it("Body records a Weigh-in and comes back to itself", async () => {
    setup();
    const shown = await open();
    await tab("Body");
    await press("Record Weigh-in");
    expect(shown.getPathname()).toBe("/weigh-ins/new");
    await fireEvent.changeText(screen.getByLabelText("Weight (kg)"), "80");
    await press("Save Weigh-in");
    expect(shown.getPathname()).toBe("/body-weight");
  });
});

/** Every route file, its address for the seeded records, and the title its header gives. */
const TITLES: Record<string, { url: (seed: Seed) => string; title: string | ((seed: Seed) => string) }> = {
  "(tabs)/(train)/index": { url: () => "/", title: "Train" },
  "(tabs)/(body)/body-weight": { url: () => "/body-weight", title: "Body" },
  "(tabs)/(insights)/analytics": { url: () => "/analytics", title: "Insights" },
  "(tabs)/(body)/weigh-ins/new": { url: () => "/weigh-ins/new", title: "Record Weigh-in" },
  "(tabs)/(body)/weigh-ins/[id]": { url: (s) => `/weigh-ins/${s.weighIn}`, title: "Weigh-in" },
  "(tabs)/(train)/settings": { url: () => "/settings", title: "Settings" },
  "(tabs)/(train)/backup": { url: () => "/backup", title: "Backup and export" },
  "(tabs)/(train)/import": { url: () => "/import", title: "Import" },
  "(tabs)/(train)/exercise-mappings": { url: () => "/exercise-mappings", title: "Exercise Mappings" },
  "(tabs)/(train)/gym-profiles/index": { url: () => "/gym-profiles", title: "Gym Profiles" },
  "(tabs)/(train)/gym-profiles/[id]": { url: (s) => `/gym-profiles/${s.gym}`, title: "Gym Profile" },
  "(tabs)/(train)/exercises/index": { url: () => "/exercises", title: "Exercises" },
  "(tabs)/(train)/exercises/new": { url: () => "/exercises/new", title: "New Custom Exercise" },
  "(tabs)/(train)/exercises/[id]": { url: () => `/exercises/${BENCH}`, title: "Exercise" },
  "(tabs)/(train)/exercises/edit/[id]": { url: () => `/exercises/edit/${BENCH}`, title: "Edit Exercise" },
  "(tabs)/(train)/programs/index": { url: () => "/programs", title: "Programs" },
  "(tabs)/(train)/programs/new": { url: () => "/programs/new", title: "New Program" },
  // A Program and a Workout Template title their header with their own name.
  "(tabs)/(train)/programs/starter": { url: () => "/programs/starter", title: "Starter Program" },
  "(tabs)/(train)/programs/[id]": { url: (s) => `/programs/${s.program}`, title: (s) => s.api.getProgram(s.program)!.name },
  "(tabs)/(train)/workout-templates/[id]/index": {
    url: (s) => `/workout-templates/${s.template}`,
    title: (s) => s.api.getWorkoutTemplate(s.template)!.name,
  },
  "(tabs)/(train)/workout-templates/[id]/add-exercise": {
    url: (s) => `/workout-templates/${s.template}/add-exercise`,
    title: "Add Exercise",
  },
  "(tabs)/(train)/sessions/start": { url: () => "/sessions/start", title: "Start Session" },
  "(tabs)/(train)/sessions/[id]/index": { url: (s) => `/sessions/${s.live}`, title: "Push A" },
  "(tabs)/(train)/sessions/[id]/add-exercise": { url: (s) => `/sessions/${s.live}/add-exercise`, title: "Add Exercise" },
  "(tabs)/(train)/sessions/[id]/add-cardio": { url: (s) => `/sessions/${s.live}/add-cardio`, title: "Add cardio" },
  "(tabs)/(train)/sessions/[id]/edit-cardio": {
    url: (s) => `/sessions/${s.live}/edit-cardio?cardioLogId=${s.cardioLog}`,
    title: "Edit cardio",
  },
  "(tabs)/(train)/sessions/[id]/swap": {
    url: (s) => `/sessions/${s.live}/swap?sessionExerciseId=${s.sessionExercise}`,
    title: "Swap Exercise",
  },
  "(tabs)/(train)/sessions/[id]/report": { url: (s) => `/sessions/${s.done}/report`, title: "Session Report" },
  "(tabs)/(train)/history/[id]": { url: (s) => `/history/${s.done}`, title: "Edit Session" },
  "(tabs)/(train)/history/compare/[id]": { url: (s) => `/history/compare/${s.done}`, title: "Compare Sessions" },
  "weekly-review": { url: () => "/weekly-review", title: "Weekly Review" },
  "report-bug": { url: () => "/report-bug", title: "Report a bug" },
  "+not-found": { url: () => "/nowhere/at-all", title: "Not found" },
};

const seed = () => {
  const { api, gym, program, template } = setup();
  const done = perform(api, template.id);
  const weighIn = api.addWeighIn({ weightKg: kg(80), recordedAt: NOW });
  const live = api.startSession({ workoutTemplateId: template.id });
  const cardioLog = api.addCardioLog(live.id, { exerciseId: ROWING, durationSeconds: 600, distanceKm: null, intensity: "easy" });
  return {
    api,
    gym: gym.id,
    program: program.id,
    template: template.id,
    done,
    weighIn: weighIn.id,
    live: live.id,
    cardioLog: cardioLog.id,
    sessionExercise: live.exercises[0].id,
  };
};
type Seed = ReturnType<typeof seed>;

describe("headers", () => {
  it("names every route file of the app here", () => {
    const routes = fs
      .readdirSync(app, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx") && !file.endsWith("_layout.tsx"))
      .map((file) => file.replace(/\.tsx$/, ""));
    expect(routes.sort()).toEqual(Object.keys(TITLES).sort());
  });

  it.each(Object.entries(TITLES))("%s has its human title, not its route", async (route, { url, title: expected }) => {
    const seeded = seed();
    const title = typeof expected === "string" ? expected : expected(seeded);
    // With a live Session, Train opens on it instead.
    if (route === "(tabs)/(train)/index") seeded.api.discardSession(seeded.live);
    await open(url(seeded));
    // The player fills the screen and draws its own title, over the set.
    const player = route === "(tabs)/(train)/sessions/[id]/index";
    expect(player ? title : headerTitle().at(-1)).toBe(title);
    // No heading in the content repeats the header's (DESIGN.md).
    expect(screen.queryAllByRole("header", { name: title })).toHaveLength(1);
    // Report a bug is one press away only where a bug is met mid-task: the live Session, and an unknown address.
    const reportable = player || route === "+not-found";
    expect(screen.queryAllByRole("button", { name: "More options" })).toHaveLength(reportable ? 1 : 0);
  });
});

describe("a live Session", () => {
  it("is what Train opens on", async () => {
    const { api, template } = setup();
    const live = api.startSession({ workoutTemplateId: template.id });
    const shown = await open();
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    // Back shows Train, whose card continues it.
    await goBack();
    await settle();
    expect(shown.getPathname()).toBe("/");
    await press("Continue Push A");
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
  });

  /** The app, opened on a live Session. */
  const onLiveSession = async (url = "/") => {
    const { api, template } = setup();
    const live = api.startSession({ workoutTemplateId: template.id });
    const shown = await open(url);
    return { api, shown, live: `/sessions/${live.id}` };
  };

  it("fills the screen, without the tabs or the mini player", async () => {
    const { shown } = await onLiveSession();
    expect(screen.getByRole("button", { name: `Done, set 1 ${BENCH_NAME}` })).toBeTruthy();
    expect(screen.queryByTestId("tab-body")).toBeNull();
    expect(screen.queryByTestId("mini-player")).toBeNull();
    expect(textProblems()).toEqual([]);
    await press("Minimise Session");
    expect(shown.getPathname()).toBe("/");
    expect(screen.getByTestId("tab-body")).toBeTruthy();
  });

  it("goes on as a mini player under the rest of the app, and is gone back to from it with what was typed", async () => {
    const { shown, live } = await onLiveSession();
    const load = () => screen.getByLabelText(`Load (kg) set 1 ${BENCH_NAME}`);
    await fireEvent.changeText(load(), "72.5");
    await press("Minimise Session");
    // Train's own card offers it there.
    expect(screen.queryByTestId("mini-player")).toBeNull();
    for (const other of ["Body", "Insights"] as const) {
      await tab(other);
      expect(screen.getByTestId("mini-player")).toHaveTextContent(new RegExp(BENCH_NAME));
      await press(/^Continue Push A\. Now: /);
      expect(shown.getPathname()).toBe(live);
      expect(load()).toHaveDisplayValue("72.5");
      // Left again, it gives back the tab it was opened from.
      await press("Minimise Session");
      expect(shown.getPathname()).toBe(other === "Body" ? "/body-weight" : "/analytics");
      expect(screen.getByTestId("mini-player")).toBeTruthy();
    }
    await tab("Train");
    await press("Programs");
    expect(screen.getByTestId("mini-player")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("counts its rest down in the mini player", async () => {
    const { api, shown, live } = await onLiveSession("/body-weight");
    const { exercises } = api.getSession(live.split("/").at(-1)!)!;
    expect(screen.queryByTestId("mini-rest")).toBeNull();
    await press(/^Continue Push A\. Now: /);
    await fireEvent.changeText(screen.getByLabelText(`Load (kg) set 1 ${BENCH_NAME}`), "60");
    await fireEvent.changeText(screen.getByLabelText(`Reps set 1 ${BENCH_NAME}`), "8");
    await press(`Done, set 1 ${BENCH_NAME}`);
    expect(exercises).toHaveLength(1);
    await press("Minimise Session");
    await tab("Body");
    expect(shown.getPathname()).toBe("/body-weight");
    expect(screen.getByTestId("mini-rest")).toHaveTextContent(/^\d+m \d+s$/);
    // Held from here, without going back to the Session.
    await press("Pause rest");
    expect(screen.getByTestId("mini-player")).toHaveTextContent(/Paused/);
    expect(api.getUnfinishedSession()!.rest!.pausedAt).toBeDefined();
    await press("Continue rest");
    expect(api.getUnfinishedSession()!.rest!.pausedAt).toBeUndefined();
    expect(textProblems()).toEqual([]);
    // Once it is over the next set is under way, with its clock.
    await press(/^Continue Push A\. Next: /);
    await press("Start set");
    await press("Minimise Session");
    await tab("Body");
    expect(screen.queryByTestId("mini-rest")).toBeNull();
    expect(screen.getByTestId("set-clock")).toHaveTextContent(/^\d+s$/);
  });

  it("turns the set's clock to warning in the mini player too, once the set is probably done", async () => {
    const { api, template } = setup();
    const { id } = api.startSession({ workoutTemplateId: template.id });
    // A rest over for longer than the 90 s a set is given.
    api.setRest(id, { startedAt: Date.now() - 300_000, endsAt: Date.now() - 91_000, reason: null });
    await open("/body-weight");
    expect(screen.getByTestId("set-clock").props.className).toContain("text-warning");
    expect(textProblems()).toEqual([]);
  });

  it("shows the Exercise just swapped in or added", async () => {
    const { shown, live } = await onLiveSession();
    await press("More options");
    await press(`Swap ${BENCH_NAME}`);
    const [first] = screen.getAllByRole("button", { name: /^Swap to / });
    const name = String(first.props.accessibilityLabel).replace("Swap to ", "");
    await fireEvent.press(first);
    await settle();
    expect(shown.getPathname()).toBe(live);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent(name);
    expect(screen.getByRole("button", { name: `Done, set 1 ${name}` })).toBeTruthy();
  });

  it("shows the first Exercise of a freestyle Session once it is added", async () => {
    const { api } = setup();
    api.startSession({ workoutTemplateId: null });
    await open();
    await press("Add Exercise");
    await fireEvent.press(screen.getAllByTestId("picker-exercise")[0]);
    await settle();
    expect(screen.queryByText("No Exercises yet")).toBeNull();
    expect(screen.getByTestId("session-exercise-name")).toBeTruthy();
  });

  it("does not take Train over again once it has been left", async () => {
    const { shown } = await onLiveSession();
    await press("Minimise Session");
    await tab("Insights");
    await tab("Train");
    expect(shown.getPathname()).toBe("/");
    await press("Continue Push A");
    expect(shown.getPathname()).toMatch(/^\/sessions\/[^/]+$/);
  });

  it("is gone from under the app once it is finished", async () => {
    setup();
    const shown = await open();
    await press("Start Push A");
    expect(shown.getPathname()).toMatch(/^\/sessions\/[^/]+$/);
    await fireEvent.changeText(screen.getByLabelText(`Load (kg) set 1 ${BENCH_NAME}`), "60");
    await fireEvent.changeText(screen.getByLabelText(`Reps set 1 ${BENCH_NAME}`), "8");
    await press(`Done, set 1 ${BENCH_NAME}`);
    await press("More options");
    await finishSession();
    await settle();
    await press("Done");
    await tab("Body");
    expect(screen.queryByTestId("mini-player")).toBeNull();
    await tab("Train");
    expect(shown.getPathname()).toBe("/");
  });

  /** Each screen the live Session opens in Train's stack, by the buttons of its plan that open it. */
  it.each([
    ["Add Exercise", "add-exercise", ["Whole plan", "Add Exercise"]],
    ["Add cardio", "add-cardio", ["Whole plan", "Add cardio"]],
    ["Swap Exercise", "swap", ["More options", `Swap ${BENCH_NAME}`]],
  ])("is under %s, which Back leaves for it", async (_name, route, buttons) => {
    const { shown, live } = await onLiveSession();
    for (const button of buttons) await press(button);
    expect(shown.getPathname()).toBe(`${live}/${route}`);
    expect(screen.queryByTestId("mini-player")).toBeNull();
    await goBack();
    expect(shown.getPathname()).toBe(live);
    await goBack();
    expect(shown.getPathname()).toBe("/");
  });

  it("leaves Back within Train as the way out, also after a bug report", async () => {
    const { shown } = await onLiveSession();
    await goBack();
    await press("Settings");
    // Report a bug is a screen over the tabs, not another tab: coming back from it moves nothing in Train.
    await press("Report a bug");
    expect(shown.getPathname()).toBe("/report-bug");
    await goBack();
    expect(shown.getPathname()).toBe("/settings");
    await goBack();
    expect(shown.getPathname()).toBe("/");
  });

  it("saves nothing, and does not crash, when a Cardio Log is deleted from the Session opened again over its edit", async () => {
    const { api } = setup();
    const live = api.startSession({ workoutTemplateId: null });
    const shown = await open(`/sessions/${live.id}`);
    await press("Add cardio");
    await press("Rowing, Stationary");
    await press("20 min", "radio");
    await press("Add Cardio Log");
    await press("Whole plan");
    await press("Edit Rowing, Stationary");
    await tab("Insights");
    await press(/^Continue Freestyle/);
    // Back on the Session itself, with its plan still open.
    await press("Delete Rowing, Stationary");
    await press("Close plan");
    await press("Minimise Session");
    await tab("Train");
    // The edit went as its Session was gone back to: nothing is left to save it from.
    expect(shown.getPathname()).toBe("/");
    expect(screen.queryByRole("button", { name: "Save Cardio Log" })).toBeNull();
    expect(api.getSession(live.id)!.cardioLogs).toEqual([]);
  });

  it("asks before going back to it closes a Cardio Log with changes", async () => {
    const { api } = setup();
    const live = api.startSession({ workoutTemplateId: null });
    const log = { exerciseId: ROWING, durationSeconds: 1200, distanceKm: null, intensity: "moderate" } as const;
    api.addCardioLog(live.id, log);
    const shown = await open(`/sessions/${live.id}`);
    await press("Whole plan");
    await press("Edit Rowing, Stationary");
    await press("30 min", "radio");
    await tab("Insights");
    await press(/^Continue Freestyle/);
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    await press("Keep editing");
    await tab("Train");
    await press("Save Cardio Log");
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    expect(api.getSession(live.id)!.cardioLogs).toMatchObject([{ durationSeconds: 1800 }]);
    await press("Edit Rowing, Stationary");
    await press("45 min", "radio");
    await tab("Insights");
    await press(/^Continue Freestyle/);
    await press("Discard changes");
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    await goBack();
    expect(shown.getPathname()).toBe("/");
    expect(api.getSession(live.id)!.cardioLogs).toMatchObject([{ durationSeconds: 1800 }]);
  });

  /** Each way into the live Session while it is already open further down Train's stack. Back once then reaching Train says it is once. */
  it.each([
    [
      "the mini player on an Exercise's page",
      async () => {
        await press("Whole plan");
        await press("Add Exercise");
        await press(`Show ${BENCH_NAME}`);
        await press(/^Continue Freestyle/);
      },
    ],
    [
      "the mini player on another tab",
      async () => {
        await press("Whole plan");
        await press("Add Exercise");
        await press(`Show ${BENCH_NAME}`);
        await tab("Body");
        await press(/^Continue Freestyle/);
        // It still gives back the tab it was opened from.
        await press("Close plan");
        await press("Minimise Session");
        await tab("Train");
        await press("Continue Freestyle");
      },
    ],
    [
      "a workout reminder's link",
      async () => {
        await press("Whole plan");
        await press("Add Exercise");
        await act(async () => router.push("/sessions/start"));
        await settle();
        await press(/^Continue Freestyle/);
      },
    ],
    [
      "the Session's own address",
      async (id: string) => {
        await press("Add cardio");
        await act(async () => router.push(`/sessions/${id}`));
        await settle();
      },
    ],
  ])("is not opened twice by %s", async (_way, openAgain) => {
    const { api } = setup();
    const live = api.startSession({ workoutTemplateId: null });
    const shown = await open(`/sessions/${live.id}`);
    await openAgain(live.id);
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    await goBack();
    expect(shown.getPathname()).toBe("/");
  });

  /** Goes back to the live Session while something stands over it. */
  const push = async (url: string) => {
    await act(async () => router.push(url));
    await settle();
  };
  const resumes = {
    "the mini player on Body": async () => {
      await tab("Body");
      await press(/^Continue /);
    },
    "the mini player on Insights": async () => {
      await tab("Insights");
      await press(/^Continue /);
    },
    "the workout reminder's Continue": async () => {
      await push("/sessions/start");
      await press(/^Continue /);
    },
    "the Session's own address": async (id: string) => push(`/sessions/${id}`),
  };
  const ways = Object.keys(resumes) as (keyof typeof resumes)[];

  /** The Alternatives of the Session's Bench Press, searched. */
  const onSwapSearch = async () => {
    const { api, template } = setup();
    const live = api.startSession({ workoutTemplateId: template.id });
    const shown = await open(`/sessions/${live.id}`);
    await push(`/sessions/${live.id}/swap?sessionExerciseId=${live.exercises[0].id}`);
    await press("Another Exercise");
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "Barbell Squat");
    await settle();
    return { api, live, shown };
  };

  /** Back once from the Session reaches Train: it is open once. */
  const backToTrain = async (shown: { getPathname: () => string }) => {
    await goBack();
    expect(shown.getPathname()).toBe("/");
  };

  // The search fills the screen: no tab bar, and so no mini player, until a page is opened from it.
  it.each(["the workout reminder's Continue", "the Session's own address"] as const)(
    "goes back over a swap's search by %s",
    async (way) => {
      const { live, shown } = await onSwapSearch();
      await resumes[way](live.id);
      expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
      await backToTrain(shown);
    },
  );

  it.each([...ways, "the mini player on the page" as const])("goes back over an Exercise previewed in that search by %s", async (way) => {
    const { live, shown } = await onSwapSearch();
    await press("Show Barbell Squat");
    if (way === "the mini player on the page") await press(/^Continue /);
    else await resumes[way](live.id);
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    await backToTrain(shown);
  });

  it("keeps Back from a swap's search going to the Alternatives", async () => {
    const { live, shown } = await onSwapSearch();
    await goBack();
    expect(shown.getPathname()).toBe(`/sessions/${live.id}/swap`);
    expect(screen.queryByLabelText("Search exercises")).toBeNull();
  });

  type Seeded = ReturnType<typeof setup> & { done: string; cardioLog: string };
  /** Each editor that asks before it is left, with a change made in it: its address, and the change. */
  const editors: Record<
    string,
    {
      url: (s: Seeded, live: string) => string;
      change: () => Promise<void>;
      kept: () => void;
    }
  > = {
    "a Cardio Log": {
      url: (s, live) => `/sessions/${live}/edit-cardio?cardioLogId=${s.cardioLog}`,
      change: () => press("30 min", "radio"),
      kept: () => expect(screen.getByRole("radio", { name: "30 min", checked: true })).toBeTruthy(),
    },
    "a new Custom Exercise": {
      url: () => "/exercises/new",
      change: async () => {
        await fireEvent.changeText(screen.getByLabelText("Name"), "Sled Push");
      },
      kept: () => expect(screen.getByLabelText("Name").props.value).toBe("Sled Push"),
    },
    "an Exercise": {
      url: () => `/exercises/edit/${BENCH}`,
      change: async () => {
        await fireEvent.changeText(screen.getByLabelText("Name"), "Sled Push");
      },
      kept: () => expect(screen.getByLabelText("Name").props.value).toBe("Sled Push"),
    },
    "a Gym Profile": {
      url: (s) => `/gym-profiles/${s.gym.id}`,
      change: async () => {
        await fireEvent.changeText(screen.getByLabelText("Name"), "Cellar");
      },
      kept: () => expect(screen.getByLabelText("Name").props.value).toBe("Cellar"),
    },
    "a past Session's set": {
      url: (s) => `/history/${s.done}`,
      change: async () => {
        await press(`Edit set 1 ${BENCH_NAME}`);
        await fireEvent.changeText(screen.getByLabelText(`Load (kg) set 1 ${BENCH_NAME}`), "70");
      },
      kept: () => expect(screen.getByLabelText(`Load (kg) set 1 ${BENCH_NAME}`).props.value).toBe("70"),
    },
  };

  const onDirtyEditor = async (editor: keyof typeof editors) => {
    const seeded = setup();
    const done = perform(seeded.api, seeded.template.id);
    const live = seeded.api.startSession({
      workoutTemplateId: seeded.template.id,
    });
    const cardioLog = seeded.api.addCardioLog(live.id, {
      exerciseId: ROWING,
      durationSeconds: 1200,
      distanceKm: null,
      intensity: "easy",
    }).id;
    const shown = await open(`/sessions/${live.id}`);
    await push(editors[editor].url({ ...seeded, done, cardioLog }, live.id));
    await editors[editor].change();
    await settle();
    return { live, shown, path: shown.getPathname() };
  };

  const cases = Object.keys(editors).flatMap((editor) =>
    ways.flatMap((way) => [
      [editor, way, "on top"] as const,
      // The reminder's way already puts Start Session over the editor.
      ...(way === "the workout reminder's Continue" ? [] : [[editor, way, "under Start Session"] as const]),
    ]),
  );

  it.each(cases)("shows %s's question, going back by %s with it %s", async (editor, way, place) => {
    const { live, shown, path: editing } = await onDirtyEditor(editor);
    const resume = async () => {
      if (place === "under Start Session") await push("/sessions/start");
      await resumes[way](live.id);
    };
    await resume();
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    await press("Keep editing");
    expect(shown.getPathname()).toBe(editing);
    editors[editor].kept();
    await resume();
    await press("Discard changes");
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    await backToTrain(shown);
  });

  it.each([
    ["Programs", "/programs"],
    ["Settings", "/settings"],
  ])("shows a Cardio Log's question from under %s", async (_name, url) => {
    const { live, shown, path: editing } = await onDirtyEditor("a Cardio Log");
    await push(url);
    await push(`/sessions/${live.id}`);
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    await press("Keep editing");
    expect(shown.getPathname()).toBe(editing);
    editors["a Cardio Log"].kept();
  });

  it("asks about two editors in turn, the top one first", async () => {
    const { live, shown, path: editing } = await onDirtyEditor("a Cardio Log");
    await push("/exercises/new");
    await editors["a new Custom Exercise"].change();
    await push(`/sessions/${live.id}`);
    await press("Discard changes");
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    await press("Keep editing");
    expect(shown.getPathname()).toBe(editing);
    editors["a Cardio Log"].kept();
    await push(`/sessions/${live.id}`);
    await press("Discard changes");
    expect(shown.getPathname()).toBe(`/sessions/${live.id}`);
    await backToTrain(shown);
  });

  it("still guards a swap's search after an editor over it is kept", async () => {
    const { live, shown } = await onSwapSearch();
    await push("/exercises/new");
    await editors["a new Custom Exercise"].change();
    await push(`/sessions/${live.id}`);
    await press("Keep editing");
    await goBack();
    await press("Discard changes");
    expect(shown.getPathname()).toBe(`/sessions/${live.id}/swap`);
    await goBack();
    expect(shown.getPathname()).toBe(`/sessions/${live.id}/swap`);
    expect(screen.queryByLabelText("Search exercises")).toBeNull();
  });

  it("leads back to Train after it is discarded, having been gone back to from an Exercise's page", async () => {
    const { api } = setup();
    const live = api.startSession({ workoutTemplateId: null });
    const shown = await open(`/sessions/${live.id}`);
    await press("Whole plan");
    await press("Add Exercise");
    await press(`Show ${BENCH_NAME}`);
    await press(/^Continue Freestyle/);
    // The Session is the one already open, with its plan still up.
    await press("Finish Session");
    await press("Discard Session");
    expect(api.getSession(live.id)).toBeNull();
    expect(shown.getPathname()).toBe("/");
    expect(headerTitle()).toEqual(["Train"]);
  });

  it("is not reopened once it is finished elsewhere", async () => {
    const { api, shown, live } = await onLiveSession();
    await goBack();
    await tab("Body");
    api.finishSession(live.split("/").at(-1)!);
    await goBack();
    expect(shown.getPathname()).toBe("/");
  });

  it("reports a bug from its menu, with the Session id replaced", async () => {
    const { api, template } = setup();
    const live = api.startSession({ workoutTemplateId: template.id });
    const shown = await open(`/sessions/${live.id}`);
    await press("More options");
    await press("Report a bug");
    expect(shown.getPathname()).toBe("/report-bug");
    await press("What will be sent");
    expect(screen.getByTestId("issue-preview")).toHaveTextContent(/Route: \/sessions\/<id>/);
  });
});

describe("Insights", () => {
  const weigh = (api: AppDataApi, ...weights: number[]) => {
    for (const [i, weight] of weights.entries())
      api.addWeighIn({ weightKg: kg(weight), recordedAt: NOW - (weights.length - 1 - i) * 7 * DAY });
  };

  it("sets the Trend Weight's weekly change against the Goal Profile's target", async () => {
    const { api } = setup();
    weigh(api, 80, 80, 80);
    await open("/analytics");
    expect(screen.getByRole("header", { name: "Trend Weight" })).toBeTruthy();
    expect(screen.getByTestId("weekly-change")).toHaveTextContent("0 kg per week");
    expect(screen.getByTestId("weekly-rate")).toHaveTextContent("0% of body weight per week: below the target range");
    expect(screen.getByLabelText("Hypertrophy target: +0.25% to +0.5% per week")).toBeTruthy();
  });

  it("says when there is no Weigh-in yet, and offers to record one", async () => {
    setup();
    await open("/analytics");
    expect(screen.getByRole("header", { name: "Trend Weight" })).toBeTruthy();
    expect(screen.getByText("No Weigh-ins yet")).toBeTruthy();
    await press("Record Weigh-in");
    expect(screen).toHavePathname("/weigh-ins/new");
  });

  it("gives an Exercise's Estimated 1RM and Personal Records under its volume", async () => {
    const { api, template } = setup();
    perform(api, template.id, 1, 60);
    await open("/analytics");
    await press("Exercises", "radio");
    expect(screen.queryByRole("header", { name: "Personal Records" })).toBeNull();
    await press(/^Barbell Bench Press/);
    expect(screen.getByRole("header", { name: "Estimated 1RM" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Personal Records" })).toBeTruthy();
    expect(within(screen.getByTestId("personal-records")).getByText("76")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });
});
