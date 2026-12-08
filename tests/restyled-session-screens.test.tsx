import { fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactElement } from "react";
import SwapRoute from "../app/sessions/[id]/swap";
import { AddCardioLogScreen } from "../src/components/AddCardioLogScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { HistoryScreen } from "../src/components/HistoryScreen";
import { HistorySessionScreen } from "../src/components/HistorySessionScreen";
import { SessionReportScreen } from "../src/components/SessionReportScreen";
import { SessionScreen } from "../src/components/SessionScreen";
import { SessionStart } from "../src/components/SessionStart";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

const mockRoute = { id: "", sessionExerciseId: "" };
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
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
    api.recordSetLog(session.exercises[0]!.id, { setType: "working", amount: 8, loadKg, rir: 1 });
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 600, distanceKm: 2, intensity: "easy" });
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
  it("Session start: the Gym Profile in chips, Start Session pinned at the bottom", async () => {
    const { api, upper } = setup();
    await show(api, <SessionStart workoutTemplateId={upper.id} />);
    expect(footer().getByRole("button", { name: "Start Session" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Commercial gym" })).toBeChecked();
    expect(textProblems()).toEqual([]);
  });

  it("Session start with an unfinished Session: Resume at the bottom", async () => {
    const { api, upper } = setup();
    api.startSession();
    await show(api, <SessionStart workoutTemplateId={upper.id} />);
    expect(footer().getByRole("button", { name: "Resume Freestyle" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("Session screen with its helpers open", async () => {
    const { api, upper } = setup();
    await show(api, <SessionScreen sessionId={api.startSession({ workoutTemplateId: upper.id }).id} />);
    await press("Plates Bench Press");
    expect(textProblems()).toEqual([]);
    await press("Warm-up Bench Press");
    expect(textProblems()).toEqual([]);
    await press("Demo Bench Press");
    expect(screen.getByRole("button", { name: "Close demo Bench Press" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("swap screen", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    mockRoute.id = session.id;
    mockRoute.sessionExerciseId = session.exercises[0]!.id;
    await show(api, <SwapRoute />);
    expect(screen.getByRole("button", { name: "Swap to Fly" })).toHaveTextContent(/Fly/);
    expect(screen.getByRole("switch", { name: "Also update the Workout Template" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("Cardio Log entry, with Add Cardio Log pinned at the bottom", async () => {
    const { api } = setup();
    await show(api, <AddCardioLogScreen sessionId={api.startSession().id} />);
    await fireEvent.changeText(screen.getByLabelText("Duration (min)"), "0");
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

  it("history", async () => {
    const { api } = setup();
    await show(api, <HistoryScreen />);
    expect(screen.getAllByTestId("history-session")).toHaveLength(2);
    expect(textProblems()).toEqual([]);
  });

  it("history with nothing in it", async () => {
    await show(createAppDataApi(openTestDatabase(), []), <HistoryScreen />);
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
