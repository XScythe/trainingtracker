import { fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactElement } from "react";
import SwapRoute from "../app/(tabs)/(train)/sessions/[id]/swap";
import { AddCardioLogScreen } from "../src/components/AddCardioLogScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { HistorySessionScreen } from "../src/components/HistorySessionScreen";
import { SessionReportScreen } from "../src/components/SessionReportScreen";
import { SessionScreen } from "../src/components/SessionScreen";
import { SessionStart } from "../src/components/SessionStart";
import { TrainScreen } from "../src/components/TrainScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";
import { kg, km } from "../src/domain/units";
import { chooseExercise } from "./support/set-table";

const mockRoute = { id: "", sessionExerciseId: "" };
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() }),
}));
jest.setTimeout(60000);

const exercise = (name: string, cardio = false): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "barbell",
  level: null,
  category: cardio ? "cardio" : "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: ["Move."],
  movementPattern: cardio ? "cardio" : "horizontal push",
  equipmentCategories: [],
  loadType: cardio ? "distance" : "external",
  unilateral: false,
  cues: ["Brace."],
});

/** Two finished Upper A Sessions and an unfinished one, at a commercial gym, with a Cardio Log. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly"), exercise("Rowing", true)]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  const train = (loadKg: number) => {
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(loadKg), rir: 1 });
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 600, distanceKm: km(2), intensity: "easy" });
    return session;
  };
  api.finishSession(train(60).id);
  const past = train(62.5);
  api.finishSession(past.id);
  return { api, upper, past: past.id };
};

const show = (api: AppDataApi, element: ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const footer = () => within(screen.getByTestId("screen-footer"));

describe("the screens around a Session, in the style guide", () => {
  it("Session start: the Gym Profiles in chips, Start Session pinned at the bottom", async () => {
    const { api, upper } = setup();
    api.createGymProfile(presetSettings("home-dumbbells"));
    await show(api, <SessionStart workoutTemplateId={upper.id} />);
    expect(footer().getByRole("button", { name: "Start Session" })).toBeTruthy();
    // The header's title says the same words, so a flow taps the button by its id.
    expect(footer().getByTestId("start-session")).toBe(footer().getByRole("button", { name: "Start Session" }));
    expect(screen.getByRole("radio", { name: "Commercial gym" })).toBeChecked();
    expect(textProblems()).toEqual([]);
  });

  it("Session start with one Gym Profile: nothing to choose", async () => {
    const { api, upper } = setup();
    await show(api, <SessionStart workoutTemplateId={upper.id} />);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(textProblems()).toEqual([]);
  });

  it("Session start with an unfinished Session: Continue at the bottom", async () => {
    const { api, upper } = setup();
    api.startSession();
    await show(api, <SessionStart workoutTemplateId={upper.id} />);
    expect(footer().getByRole("button", { name: "Continue Freestyle" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("Session screen with its helpers open", async () => {
    const { api, upper } = setup();
    await show(api, <SessionScreen sessionId={api.startSession({ workoutTemplateId: upper.id }).id} />);
    await press("Options Bench Press");
    expect(textProblems()).toEqual([]);
    await press("Plates Bench Press");
    expect(textProblems()).toEqual([]);
    await chooseExercise("Warm-up", "Bench Press");
    expect(textProblems()).toEqual([]);
    await press("Options set 1 Bench Press");
    expect(textProblems()).toEqual([]);
    await press("Done set 1 Bench Press");
    await chooseExercise("How to", "Bench Press");
    expect(screen.getByRole("button", { name: "Close demo Bench Press" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("swap screen", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    mockRoute.id = session.id;
    mockRoute.sessionExerciseId = session.exercises[0].id;
    await show(api, <SwapRoute />);
    expect(screen.getByRole("button", { name: "Swap to Fly" })).toHaveTextContent(/Fly/);
    expect(screen.getByRole("switch", { name: "Also update the Workout Template" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("Cardio Log entry, with Add Cardio Log pinned at the bottom", async () => {
    const { api } = setup();
    await show(api, <AddCardioLogScreen sessionId={api.startSession().id} />);
    expect(textProblems()).toEqual([]);
    await press("Rowing");
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Rowing"), "0");
    expect(footer().getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    expect(textProblems()).toEqual([]);
  });

  it("Session Report: totals as numbers, Done pinned at the bottom", async () => {
    const { api, past } = setup();
    await show(api, <SessionReportScreen sessionId={past} />);
    expect(screen.getByTestId("report-hard-sets")).toHaveAccessibleName("Hard Sets 1");
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 500 kg");
    expect(footer().getByRole("button", { name: "Done" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("past Sessions on Train", async () => {
    const { api } = setup();
    await show(api, <TrainScreen />);
    expect(screen.getAllByTestId("history-session")).toHaveLength(2);
    expect(textProblems()).toEqual([]);
  });

  it("Train with no past Sessions", async () => {
    await show(createAppDataApi(openTestDatabase(), []), <TrainScreen />);
    expect(screen.getByText("No Sessions yet.")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("a past Session, being edited and being deleted", async () => {
    const { api, past } = setup();
    await show(api, <HistorySessionScreen sessionId={past} />);
    await press("Edit set 1 Bench Press");
    await press("Delete Session");
    expect(textProblems()).toEqual([]);
  });
});

/** The type size of a header, from its classes. */
const sizeOf = (header: { props: { className?: string } }) =>
  /\btext-(display|title|heading|body|caption)\b/.exec(header.props.className ?? "")?.[1];

type Fixture = ReturnType<typeof setup>;
/** Every screen and sheet with a title, what opens it, and its title. */
const TITLED: { title: string; open: (f: Fixture) => Promise<unknown> }[] = [
  { title: "Upper A", open: (f) => show(f.api, <SessionStart workoutTemplateId={f.upper.id} />) },
  { title: "Freestyle", open: (f) => show(f.api, <SessionStart workoutTemplateId={null} />) },
  {
    title: "Swap Bench Press",
    open: (f) => {
      const session = f.api.startSession({ workoutTemplateId: f.upper.id });
      mockRoute.id = session.id;
      mockRoute.sessionExerciseId = session.exercises[0].id;
      return show(f.api, <SwapRoute />);
    },
  },
  { title: "Upper A", open: (f) => show(f.api, <SessionReportScreen sessionId={f.past} />) },
  { title: "Upper A", open: (f) => show(f.api, <HistorySessionScreen sessionId={f.past} />) },
];

describe("titles", () => {
  it.each(TITLED)("are title size on $title, with its sections and cards at heading size", async ({ title, open }) => {
    await open(setup());
    const [first, ...rest] = screen.getAllByRole("header");
    expect(first).toHaveTextContent(title);
    expect(sizeOf(first)).toBe("title");
    expect(rest.map(sizeOf).filter((size) => size !== "heading")).toEqual([]);
  });

  // The navigation header holds its title, so every heading in it is an Exercise's row.
  it("are not repeated in the live Session, whose rows are at body size", async () => {
    const { api, upper } = setup();
    await show(api, <SessionScreen sessionId={api.startSession({ workoutTemplateId: upper.id }).id} />);
    expect(screen.queryByText("Upper A")).toBeNull();
    expect(
      screen
        .getAllByRole("header")
        .map(sizeOf)
        .filter((size) => size !== "body"),
    ).toEqual([]);
  });

  it("is title size on a demo sheet", async () => {
    const { api, upper } = setup();
    await show(api, <SessionScreen sessionId={api.startSession({ workoutTemplateId: upper.id }).id} />);
    await chooseExercise("How to", "Bench Press");
    // The card behind the sheet has a heading of the same name.
    expect(screen.getAllByRole("header", { name: "Bench Press" }).map(sizeOf)).toContain("title");
  });
});

/** What is drawn as an EmptyState with this title: a centred heading, not a muted sentence. */
const EMPTY_STATE_TITLE = ["text-center", "font-display", "text-heading", "text-text"];
const classesOf = (title: string) => String(screen.getByText(title).props.className).split(" ");

describe("empty lists", () => {
  it("Cardio Log entry: the library has no cardio Exercise at all", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press")]);
    await show(api, <AddCardioLogScreen sessionId={api.startSession().id} />);
    expect(classesOf("No cardio Exercises")).toEqual(expect.arrayContaining(EMPTY_STATE_TITLE));
  });

  it.each([
    ["never logged", async () => {}],
    ["emptied by deleting its Set Logs", () => fireEvent.press(screen.getByRole("button", { name: "Delete set 1 Bench Press" }))],
  ])("a past Session: an Exercise %s", async (how, empty) => {
    const { api, upper, past } = setup();
    let id = past;
    if (how === "never logged") {
      const session = api.startSession({ workoutTemplateId: upper.id });
      api.finishSession(session.id);
      id = session.id;
    }
    await show(api, <HistorySessionScreen sessionId={id} />);
    await empty();
    expect(classesOf("No Set Logs.")).toEqual(expect.arrayContaining(EMPTY_STATE_TITLE));
    expect(textProblems()).toEqual([]);
  });

  it.each([
    ["no working load", "", "Enter the working load to see warm-ups."],
    ["a load that is not one", "abc", "That isn't a load: enter 0 or more"],
    ["a load too light to warm up to", "20", "No warm-up sets suggested for this load."],
  ])("the Warm-up helper: %s", async (_how, load, title) => {
    const { api, upper } = setup();
    await show(api, <SessionScreen sessionId={api.startSession({ workoutTemplateId: upper.id }).id} />);
    await chooseExercise("Warm-up", "Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Bench Press"), load);
    expect(classesOf(title)).toEqual(expect.arrayContaining(EMPTY_STATE_TITLE));
    expect(textProblems()).toEqual([]);
  });
});

describe("primary actions", () => {
  /** The accent action is in the footer, once, and nowhere in what scrolls. */
  const placeOf = (name: string) => ({
    footer: footer().queryAllByRole("button", { name }).length,
    body: within(screen.getByTestId("screen-body")).queryAllByRole("button", { name }).length,
  });
  const PINNED = { footer: 1, body: 0 };
  const accent = () => screen.queryAllByRole("button").filter((b) => String(b.props.className).includes("bg-accent"));

  it.each(["valid", "invalid"])("Save of a %s edit to a past Set Log is pinned at the bottom", async (kind) => {
    const { api, past } = setup();
    await show(api, <HistorySessionScreen sessionId={past} />);
    expect(screen.queryByTestId("screen-footer")).toBeNull();
    await press("Edit set 1 Bench Press");
    if (kind === "invalid") await fireEvent.changeText(screen.getByLabelText("Reps set 1 Bench Press"), "0");
    expect(placeOf("Save set 1 Bench Press")).toEqual(PINNED);
    expect(accent()).toHaveLength(kind === "valid" ? 1 : 0);
    await press("Cancel set 1 Bench Press");
    expect(screen.queryByTestId("screen-footer")).toBeNull();
  });

  it("Save follows the Set Log being edited, starting from what that one holds, and writes only it", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (const amount of [8, 6])
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(60), rir: null });
    api.finishSession(session.id);
    await show(api, <HistorySessionScreen sessionId={session.id} />);
    await press("Edit set 1 Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Bench Press"), "12");
    // What is typed would be lost, so the others wait.
    expect(screen.getByRole("button", { name: "Edit set 2 Bench Press" })).toBeDisabled();
    await press("Cancel set 1 Bench Press");
    await press("Edit set 2 Bench Press");
    expect(screen.getByLabelText("Reps set 2 Bench Press").props.value).toBe("6");
    expect(placeOf("Save set 2 Bench Press")).toEqual(PINNED);
    expect(accent()).toHaveLength(1);
    await fireEvent.changeText(screen.getByLabelText("Reps set 2 Bench Press"), "7");
    await press("Save set 2 Bench Press");
    expect(api.getSession(session.id)!.exercises[0].setLogs.map((l) => l.amount)).toEqual([8, 7]);
    expect(screen.queryByTestId("screen-footer")).toBeNull();
  });

  it("Save goes away with a Session whose edited Set Log is deleted with it", async () => {
    const { api, past } = setup();
    await show(api, <HistorySessionScreen sessionId={past} />);
    await press("Edit set 1 Bench Press");
    await press("Delete Session");
    expect(placeOf("Save set 1 Bench Press")).toEqual(PINNED);
    expect(accent()).toHaveLength(1);
  });

  it.each([
    ["Start Session", (f: Fixture) => show(f.api, <SessionStart workoutTemplateId={f.upper.id} />)],
    [
      "Add Cardio Log",
      async (f: Fixture) => {
        await show(f.api, <AddCardioLogScreen sessionId={f.api.startSession().id} />);
        await press("Rowing");
      },
    ],
    ["Done", (f: Fixture) => show(f.api, <SessionReportScreen sessionId={f.past} />)],
    [
      "Log 62.5 kg × 9 reps",
      (f: Fixture) => show(f.api, <SessionScreen sessionId={f.api.startSession({ workoutTemplateId: f.upper.id }).id} />),
    ],
  ])("%s is pinned at the bottom", async (name, open) => {
    await open(setup());
    expect(placeOf(name)).toEqual(PINNED);
  });
});
