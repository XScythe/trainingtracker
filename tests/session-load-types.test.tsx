import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import AddCardioLogRoute from "../app/sessions/[id]/add-cardio";
import SessionRoute from "../app/sessions/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType, MovementPattern } from "../src/domain/exercise-enrichment";

jest.setTimeout(60000);

const exercise = (
  name: string,
  loadType: LoadType = "external",
  extra: Partial<Pick<BundledExercise, "unilateral" | "movementPattern">> = {},
): BundledExercise => ({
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
  ...extra,
});
const cardio: { movementPattern: MovementPattern } = { movementPattern: "cardio" };

const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("Dip", "bodyweight"),
    exercise("Assisted Pull-up", "assisted"),
    exercise("Plank", "time"),
    exercise("Rowing Piece", "distance"),
    exercise("Split Squat", "external", { unilateral: true }),
    exercise("Treadmill", "distance", cardio),
    exercise("Cycling", "time", cardio),
    exercise("Bench Press"),
  ]);
  api.setWeightUnit(unit);
  return { api, session: api.startSession() };
};

const openAt = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    { _layout: Layout, "sessions/[id]/index": SessionRoute, "sessions/[id]/add-cardio": AddCardioLogRoute },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text);
};

describe("Load Types in the Session screen", () => {
  it("names the load of a bodyweight Exercise as added and an assisted one as assistance, and signs it when logged", async () => {
    const { api, session } = setup();
    api.addSessionExercise(session.id, "Dip");
    api.addSessionExercise(session.id, "Assisted_Pull-up");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Added load (kg) Dip"), "20");
    await fireEvent.changeText(screen.getByLabelText("Reps Dip"), "10");
    await press("Record set Dip");
    await fireEvent.changeText(screen.getByLabelText("Assistance (kg) Assisted Pull-up"), "25");
    await fireEvent.changeText(screen.getByLabelText("Reps Assisted Pull-up"), "6");
    await press("Record set Assisted Pull-up");
    expectTexts("set-log", ["1. +20 kg × 10 reps · working", "1. −25 kg × 6 reps · working"]);
    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs[0].loadKg)).toEqual([20, 25]);
  });

  it("logs a distance Exercise in the user's distance unit, kept in km: km for kg, miles for lb", async () => {
    for (const [unit, label, typed, shown, storedKm] of [
      ["kg", "km", "2.5", "2.5 km", 2.5],
      ["lb", "mi", "3.1", "3.1 mi", 4.989],
    ] as const) {
      const { api, session } = setup(unit);
      api.addSessionExercise(session.id, "Rowing_Piece");
      await openAt(api, `/sessions/${session.id}`);
      await fireEvent.changeText(screen.getByLabelText(`Distance (${label}) Rowing Piece`), typed);
      await press("Record set Rowing Piece");
      expectTexts("set-log", [`1. ${shown} · working`]);
      expect(api.getSession(session.id)?.exercises[0].setLogs[0]).toMatchObject({ measure: "km" });
      expect(api.getSession(session.id)?.exercises[0].setLogs[0].amount).toBeCloseTo(storedKm, 3);
    }
  });
});

describe("a unilateral Exercise in the Session screen", () => {
  it("is logged per side: a set needs a side, and the next set starts on the other side", async () => {
    const { api, session } = setup();
    api.addSessionExercise(session.id, "Split_Squat");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Split Squat"), "20");
    await fireEvent.changeText(screen.getByLabelText("Reps Split Squat"), "10");
    expect(screen.getByText("side is required: left or right")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record set Split Squat" })).toBeDisabled();

    await fireEvent.press(screen.getByRole("radio", { name: "Left Split Squat" }));
    expect(screen.queryByText("side is required: left or right")).toBeNull();
    await press("Record set Split Squat");
    expect(screen.getByRole("radio", { name: "Right Split Squat" })).toBeChecked();

    // The right side has its own reps and load.
    await fireEvent.changeText(screen.getByLabelText("Reps Split Squat"), "8");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Split Squat"), "22.5");
    await press("Record set Split Squat");
    expect(screen.getByRole("radio", { name: "Left Split Squat" })).toBeChecked();

    expectTexts("set-log", ["1. 20 kg × 10 reps · left · working", "2. 22.5 kg × 8 reps · right · working"]);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toMatchObject([
      { side: "left", amount: 10, loadKg: 20 },
      { side: "right", amount: 8, loadKg: 22.5 },
    ]);
  });

  it("offers no side for an Exercise that is not unilateral", async () => {
    const { api, session } = setup();
    api.addSessionExercise(session.id, "Bench_Press");
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.queryByRole("radio", { name: "Left Bench Press" })).toBeNull();
  });
});

describe("Cardio Logs in the Session screen", () => {
  it("adds one to a freestyle Session: pick a cardio Exercise, then duration, distance and intensity", async () => {
    const { api, session } = setup();
    await openAt(api, `/sessions/${session.id}`);
    await press("Add cardio");
    // Only cardio Exercises are offered.
    expect(screen.queryByRole("radio", { name: "Bench Press" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    await fireEvent.press(screen.getByRole("radio", { name: "Treadmill" }));
    await fireEvent.changeText(screen.getByLabelText("Duration (min)"), "25");
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "4.2");
    await fireEvent.press(screen.getByRole("radio", { name: "Vigorous" }));
    await press("Add Cardio Log");

    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expectTexts("cardio-log", ["Treadmill · 25 min · 4.2 km · vigorous"]);
    expect(api.getSession(session.id)?.cardioLogs).toMatchObject([
      { exerciseId: "Treadmill", durationSeconds: 1500, distanceKm: 4.2, intensity: "vigorous" },
    ]);
  });

  it("adds one to a Session from a Workout Template, without a distance", async () => {
    const { api } = setup();
    const program = api.createProgram({ name: "Upper", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    api.addExerciseSlot(template.id, "Bench_Press");
    api.discardSession(api.getUnfinishedSession()!.id);
    const followed = api.startSession({ workoutTemplateId: template.id });
    await openAt(api, `/sessions/${followed.id}`);
    await press("Add cardio");
    await fireEvent.press(screen.getByRole("radio", { name: "Cycling" }));
    await fireEvent.changeText(screen.getByLabelText("Duration (min)"), "20.5");
    await fireEvent.press(screen.getByRole("radio", { name: "Easy" }));
    await press("Add Cardio Log");
    expectTexts("cardio-log", ["Cycling · 20:30 min · easy"]);
    expect(api.getSession(followed.id)?.cardioLogs[0]).toMatchObject({ durationSeconds: 1230, distanceKm: null });
  });

  it("takes a distance in miles for lb, stored in km", async () => {
    const { api, session } = setup("lb");
    await openAt(api, `/sessions/${session.id}`);
    await press("Add cardio");
    await fireEvent.press(screen.getByRole("radio", { name: "Treadmill" }));
    await fireEvent.changeText(screen.getByLabelText("Duration (min)"), "30");
    await fireEvent.changeText(screen.getByLabelText("Distance (mi)"), "3");
    await press("Add Cardio Log");
    expectTexts("cardio-log", ["Treadmill · 30 min · 3 mi · moderate"]);
    expect(api.getSession(session.id)?.cardioLogs[0].distanceKm).toBeCloseTo(4.828, 3);
  });

  it("will not add one without an Exercise or a duration", async () => {
    const { api, session } = setup();
    await openAt(api, `/sessions/${session.id}/add-cardio`);
    await fireEvent.changeText(screen.getByLabelText("Duration (min)"), "0");
    expect(screen.getByText("duration must be a whole number of seconds from 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    await fireEvent.press(screen.getByRole("radio", { name: "Treadmill" }));
    await fireEvent.changeText(screen.getByLabelText("Duration (min)"), "10");
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "0");
    expect(screen.getByText("distance must be above 0 km")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "");
    expect(screen.getByRole("button", { name: "Add Cardio Log" })).toBeEnabled();
  });
});
