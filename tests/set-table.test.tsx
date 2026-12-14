import { Stack } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Keyboard } from "react-native";
import HistorySessionRoute from "../app/history/[id]";
import SessionRoute from "../app/sessions/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";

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

/** Upper A: Bench Press, then Fly, three sets of 6 to 15 reps each. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly")]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Fly");
  return { api, upper };
};

/** A finished Session of Upper A with these Bench Press sets, as `[loadKg, reps]`. */
const performed = (api: AppDataApi, workoutTemplateId: string, sets: [number, number][]) => {
  // A day ago: last performance is the one that started before this Session did.
  const clock = jest.spyOn(Date, "now").mockReturnValue(Date.now() - 86_400_000);
  const session = api.startSession({ workoutTemplateId });
  for (const [loadKg, amount] of sets) {
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: null });
  }
  api.finishSession(session.id);
  clock.mockRestore();
};

const open = async (api: AppDataApi, sessionId: string) =>
  renderRouter(
    {
      _layout: () => (
        <AppDataProvider api={api}>
          <Stack />
        </AppDataProvider>
      ),
      "sessions/[id]/index": SessionRoute,
    },
    { initialUrl: `/sessions/${sessionId}` },
  );

const start = async (api: AppDataApi, workoutTemplateId: string) => {
  const session = api.startSession({ workoutTemplateId });
  await open(api, session.id);
  return session;
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const field = (name: string) => screen.getByLabelText(name);
const benchLogs = (api: AppDataApi) => api.getUnfinishedSession()!.exercises[0].setLogs;
/** The accessible names of the logged sets' filled ✓, in order. */
const loggedSets = () => screen.queryAllByTestId("set-log").map((e) => e.props.accessibilityLabel as string);

describe("the set table", () => {
  it("logs a set prefilled from the Progression Suggestion with one tap", async () => {
    const { api, upper } = setup();
    performed(api, upper.id, [
      [20, 8],
      [20, 8],
    ]);
    await start(api, upper.id);

    expect(field("Load (kg) set 1 Bench Press")).toHaveDisplayValue("20");
    expect(field("Reps set 1 Bench Press")).toHaveDisplayValue("9");
    await press("Log set 1 Bench Press");

    expect(benchLogs(api)).toMatchObject([{ setType: "working", amount: 9, loadKg: 20, rir: null, note: null }]);
    expect(loggedSets()).toEqual(["Logged set 1 Bench Press: 20 kg × 9 reps · working"]);
    // Two sets of the prescribed three are left, filled the same.
    expect(field("Reps set 3 Bench Press")).toHaveDisplayValue("9");
    await press("Log set 2 Bench Press");
    expect(benchLogs(api)).toHaveLength(2);
  });

  it("records the load and reps typed into the row", async () => {
    const { api, upper } = setup();
    await start(api, upper.id);
    expect(screen.getByRole("button", { name: "Log set 1 Bench Press" })).toBeDisabled();

    await fireEvent.changeText(field("Load (kg) set 1 Bench Press"), "62.5");
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "8");
    await press("Log set 1 Bench Press");

    expect(benchLogs(api)).toMatchObject([{ amount: 8, loadKg: 62.5 }]);
    // With no history the next row starts from the set just logged.
    expect(field("Load (kg) set 2 Bench Press")).toHaveDisplayValue("62.5");
    expect(field("Reps set 2 Bench Press")).toHaveDisplayValue("8");
  });

  it("saves the Set Type, RIR and note chosen in the set label's sheet, with no chip on the row", async () => {
    const { api, upper } = setup();
    await start(api, upper.id);
    expect(screen.queryAllByRole("radio")).toEqual([]);

    await press("Options set 1 Bench Press");
    await fireEvent.press(screen.getByRole("radio", { name: "Failure set 1 Bench Press" }));
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 set 1 Bench Press" }));
    await fireEvent.changeText(field("Note"), "grip slipped");
    await press("Done set 1 Bench Press");
    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(screen.getByRole("button", { name: "Options set 1 Bench Press" })).toHaveTextContent("F");
    expect(screen.getByText("RIR 0 · grip slipped")).toBeTruthy();

    await fireEvent.changeText(field("Load (kg) set 1 Bench Press"), "20");
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "8");
    await press("Log set 1 Bench Press");

    expect(benchLogs(api)).toMatchObject([{ setType: "failure", rir: 0, note: "grip slipped" }]);
    // The next set is a plain Working set again.
    expect(screen.getByRole("button", { name: "Options set 2 Bench Press" })).toHaveTextContent("2");
    await fireEvent.changeText(field("Reps set 2 Bench Press"), "8");
    await press("Log set 2 Bench Press");
    expect(benchLogs(api)[1]).toMatchObject({ setType: "working", rir: null, note: null });
  });

  it("shows a set's note in History, and editing the set there keeps it", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const { id } = session.exercises[0];
    api.recordSetLog(id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null, note: "grip slipped" });
    api.finishSession(session.id);
    await renderRouter(
      {
        _layout: () => (
          <AppDataProvider api={api}>
            <Stack />
          </AppDataProvider>
        ),
        "history/[id]": HistorySessionRoute,
      },
      { initialUrl: `/history/${session.id}` },
    );

    expect(screen.getByText("grip slipped")).toBeTruthy();
    await press("Edit set 1 Bench Press");
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "9");
    await press("Save set 1 Bench Press");
    expect(api.getSession(session.id)!.exercises[0].setLogs).toMatchObject([{ amount: 9, note: "grip slipped" }]);
  });

  it("shows last Session's set at the same position, and tapping it copies it into the row", async () => {
    const { api, upper } = setup();
    performed(api, upper.id, [
      [22, 10],
      [20, 7],
    ]);
    await start(api, upper.id);
    expect(screen.getByRole("button", { name: "Previous set 2 Bench Press: 20 kg × 7 reps" })).toHaveTextContent("20 × 7");

    await press("Previous set 2 Bench Press: 20 kg × 7 reps");
    expect(field("Load (kg) set 2 Bench Press")).toHaveDisplayValue("20");
    expect(field("Reps set 2 Bench Press")).toHaveDisplayValue("7");
    await press("Log set 2 Bench Press");
    expect(benchLogs(api)).toMatchObject([{ amount: 7, loadKg: 20 }]);
  });

  it("neither prefills nor copies a previous set of another Load Type", async () => {
    const { api, upper } = setup();
    performed(api, upper.id, [[20, 8]]);
    const bench = api.getExercise("Bench_Press")!;
    api.updateExercise("Bench_Press", { ...bench, loadType: "assisted" });
    await start(api, upper.id);

    expect(screen.queryByRole("button", { name: /^Previous set 1 Bench Press/ })).toBeNull();
    expect(screen.getByLabelText("Previous set 1 Bench Press: 20 kg × 8 reps")).toHaveTextContent("20 kg × 8 reps");
    expect(field("Assistance (kg) set 1 Bench Press")).toHaveDisplayValue("");
    expect(field("Reps set 1 Bench Press")).toHaveDisplayValue("");
  });

  it("edits the Set Log of a logged row in place", async () => {
    const { api, upper } = setup();
    await start(api, upper.id);
    await fireEvent.changeText(field("Load (kg) set 1 Bench Press"), "20");
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "8");
    await press("Log set 1 Bench Press");

    await fireEvent.changeText(field("Reps set 1 Bench Press"), "10");
    expect(benchLogs(api)).toMatchObject([{ amount: 10, loadKg: 20 }]);

    // A value that cannot be saved says why, and leaving the field goes back to what is saved.
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "");
    expect(screen.getByText("reps must be a whole number from 1")).toBeTruthy();
    expect(benchLogs(api)).toMatchObject([{ amount: 10 }]);
    await fireEvent(field("Reps set 1 Bench Press"), "blur");
    expect(field("Reps set 1 Bench Press")).toHaveDisplayValue("10");
    expect(screen.queryByText("reps must be a whole number from 1")).toBeNull();
  });

  it("deletes a set from its sheet with an undo snackbar that restores the Set Log, and no confirm", async () => {
    const { api, upper } = setup();
    await start(api, upper.id);
    for (const reps of ["8", "6"]) {
      const n = benchLogs(api).length + 1;
      await fireEvent.changeText(field(`Load (kg) set ${n} Bench Press`), "20");
      await fireEvent.changeText(field(`Reps set ${n} Bench Press`), reps);
      await press(`Log set ${n} Bench Press`);
    }
    const before = benchLogs(api);

    await fireEvent(screen.getByRole("button", { name: /^Logged set 1 Bench Press/ }), "longPress");
    await press("Delete set 1 Bench Press");
    expect(benchLogs(api)).toEqual([before[1]]);
    expect(screen.getByText("Set deleted")).toBeTruthy();

    await press("Undo delete set");
    expect(benchLogs(api)).toEqual(before);
    expect(screen.queryByText("Set deleted")).toBeNull();
  });

  it("lets the undo snackbar go by itself", async () => {
    const { api, upper } = setup();
    await start(api, upper.id);
    await fireEvent.changeText(field("Load (kg) set 1 Bench Press"), "20");
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "8");
    await press("Log set 1 Bench Press");
    jest.useFakeTimers();
    try {
      await press("Options set 1 Bench Press");
      await press("Delete set 1 Bench Press");
      await act(() => jest.advanceTimersByTime(10_000));
      expect(screen.queryByText("Set deleted")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("has the accent on the next set's ✓, and on Finish Session once every prescribed set is logged", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    const session = api.getUnfinishedSession()!;
    for (const entry of session.exercises) {
      for (let i = 0; i < (entry === session.exercises[0] ? 2 : 3); i++) {
        api.recordSetLog(entry.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null });
      }
    }
    await open(api, session.id);
    const accent = () =>
      screen
        .queryAllByRole("button")
        .filter((b) => String(b.props.className).split(" ").includes("bg-accent"))
        .map((b) => b.props.accessibilityLabel ?? "");

    expect(accent()).toEqual(["Log set 3 Bench Press"]);
    await press("Log set 3 Bench Press");
    expect(accent()).toEqual(["Finish Session"]);
  });

  it.each([
    { keyboard: true, focused: ["Load (kg) set 2 Bench Press"] },
    { keyboard: false, focused: [] },
  ])("moves focus to the next row after ✓ only if the keyboard is up ($keyboard)", async ({ keyboard, focused }) => {
    const { api, upper } = setup();
    await start(api, upper.id);
    await fireEvent.changeText(field("Load (kg) set 1 Bench Press"), "40");
    await fireEvent.changeText(field("Reps set 1 Bench Press"), "8");
    const { default: nativeMethods } = jest.requireActual<{ default: { focus: jest.Mock } }>(
      "@react-native/jest-preset/jest/MockNativeMethods",
    );
    const { focus } = nativeMethods;
    focus.mockClear();
    const visible = jest.spyOn(Keyboard, "isVisible").mockReturnValue(keyboard);

    await press("Log set 1 Bench Press");

    // The mocked focus() is shared by every input: `this` says which one was asked.
    const asked = focus.mock.contexts as unknown as { props: { accessibilityLabel: string } }[];
    expect(asked.map((input) => input.props.accessibilityLabel)).toEqual(focused);
    visible.mockRestore();
  });

  it("adds a set past the prescription, and removes an added one again", async () => {
    const { api, upper } = setup();
    await start(api, upper.id);
    expect(screen.queryByLabelText("Reps set 4 Bench Press")).toBeNull();
    await press("+ Add set Bench Press");
    await press("Options set 4 Bench Press");
    await press("Remove set 4 Bench Press");
    expect(screen.queryByLabelText("Reps set 4 Bench Press")).toBeNull();
  });
});
