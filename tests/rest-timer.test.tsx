import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { SessionScreen } from "../src/components/SessionScreen";
import { SettingsScreen } from "../src/components/SettingsScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { footerLayout } from "./support/layout";
import { chooseSet, finishSession, nextSet, tapLog } from "./support/set-table";

jest.mock("expo-router", () => ({
  Link: () => null,
  useFocusEffect: () => undefined,
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn(), dismissTo: jest.fn(), replace: jest.fn() }),
}));
jest.setTimeout(60000);

const START = new Date("2026-03-02T10:00:00Z").getTime();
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

/** Home dumbbells; a Hypertrophy Program whose Upper A has Bench Press and Fly, each resting 2m 30s. Curl is in no template. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly"), exercise("Curl")]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Fly");
  return { api, upper };
};

const openSession = (api: AppDataApi, sessionId: string) =>
  render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const recordSet = async (name: string) => {
  const set = await nextSet(name);
  await fireEvent.changeText(screen.getByLabelText(`Load (kg) ${set}`), "40");
  await fireEvent.changeText(screen.getByLabelText(`Reps ${set}`), "8");
  await tapLog(name);
};
const advance = (seconds: number) => act(() => jest.advanceTimersByTime(seconds * 1000));
const remaining = () => screen.getByTestId("rest-timer");

beforeEach(() => {
  // Only the clock and intervals are faked; the test renderer needs real timeouts to settle.
  jest.useFakeTimers({
    now: START,
    doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

describe("Rest Timer on the Session screen", () => {
  it("starts with the prescribed rest when a set is recorded, and counts down", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    expect(screen.queryByTestId("rest-timer")).toBeNull();

    await recordSet("Bench Press");
    expect(remaining()).toHaveTextContent("2m 30s");
    await advance(30);
    expect(remaining()).toHaveTextContent("2m");
  });

  it("is held where it is, and runs on from there", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(30);
    await press("Pause rest");
    expect(screen.getAllByTestId("rest-caption")[0]).toHaveTextContent("Paused");
    await advance(300);
    expect(remaining()).toHaveTextContent("2m");
    expect(remaining()).toHaveAccessibleName("Rest 2 minutes, paused");
    await press("Continue rest");
    await advance(20);
    expect(remaining()).toHaveTextContent("1m 40s");
  });

  it("can be skipped while it is held", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await press("Pause rest");
    await press("Skip rest");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(api.getSession(session.id)?.rest).toBeNull();
  });

  it("draws only the running countdown in the 40 sp number: the status that it is over is on its own scale", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    const classes = () => String(screen.getByTestId("rest-countdown").props.className).split(" ");
    expect(classes()).toContain("text-timer");
    await advance(150);
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(classes()).not.toContain("text-timer");
    expect(classes()).toContain("text-heading");
  });

  it.each<{ how: string; end: () => Promise<unknown> }>([
    {
      how: "it was held and ran on",
      end: async () => (await press("Pause rest"), await advance(60), await press("Continue rest"), advance(150)),
    },
    { how: "it passed long ago", end: () => advance(3600) },
  ])("keeps the status on the heading scale when the rest is over because $how", async ({ end }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await end();
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(String(remaining().props.className).split(" ")).not.toContain("text-timer");
  });

  it("shows the rest over once the time has passed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(150);
    expect(remaining()).toHaveTextContent(/^Rest over/);
  });

  it("skips the rest", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await press("Skip rest");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(api.getSession(session.id)?.rest).toBeNull();
  });

  it("restarts the rest from a later set", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(100);
    await tapLog("Bench Press");
    expect(remaining()).toHaveTextContent("2m 30s");
  });

  it("shows the correct remaining time when the app is reopened mid-rest", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    await first.unmount();

    jest.setSystemTime(START + 60_000);
    await openSession(api, session.id);
    expect(remaining()).toHaveTextContent("1m 30s");
    await advance(30);
    expect(remaining()).toHaveTextContent("1m");
  });

  it("reopens to a finished rest when the time passed while the app was closed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    await first.unmount();
    jest.setSystemTime(START + 600_000);
    await openSession(api, session.id);
    expect(remaining()).toHaveTextContent(/^Rest over/);
  });

  it("starts after the set of the last Exercise of a Superset only", async () => {
    const { api, upper } = setup();
    api.groupSuperset(
      upper.id,
      api.listExerciseSlots(upper.id).map((s) => s.id),
    );
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    await recordSet("Fly");
    expect(remaining()).toHaveTextContent("2m 30s");
  });

  it("uses the default rest from settings for a freestyle Exercise", async () => {
    const { api } = setup();
    api.setDefaultRestSeconds(45);
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    await openSession(api, session.id);
    await recordSet("Fly");
    expect(remaining()).toHaveTextContent("45s");
  });

  it("clears the rest when the Session is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await finishSession();
    expect(api.getSession(session.id)?.rest).toBeNull();
  });
});

describe("default rest setting", () => {
  it("is shown and chosen from a sheet of durations, none at all among them", async () => {
    const { api } = setup();
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    await press("Default rest: 1m 30s");
    expect(screen.getByRole("radio", { name: "1m 30s" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "1m 45s" }));
    expect(api.getDefaultRestSeconds()).toBe(105);
    await press("Default rest: 1m 45s");
    await fireEvent.press(screen.getByRole("radio", { name: "0s" }));
    expect(screen.getByRole("button", { name: "Default rest: 0s" })).toBeTruthy();
    expect(api.getDefaultRestSeconds()).toBe(0);
    // One that is not offered is typed.
    await press("Default rest: 0s");
    await press("Another rest");
    await fireEvent.changeText(screen.getByLabelText("Rest (s)"), "100,5");
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Rest (s)"), "100");
    await press("Done");
    expect(screen.getByRole("button", { name: "Default rest: 1m 40s" })).toBeTruthy();
    expect(api.getDefaultRestSeconds()).toBe(100);
  });

  it("has the switch that keeps every rest as prescribed", async () => {
    const { api, upper } = setup();
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    const adapt = () => screen.getByRole("switch", { name: "Adapt the rest to each set" });
    expect(adapt()).toBeChecked();
    await fireEvent.press(adapt());
    expect(adapt()).not.toBeChecked();
    await screen.unmount();

    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await chooseSet("Bench Press", "Failure");
    await recordSet("Bench Press");
    expect(remaining()).toHaveTextContent("2m 30s");
  });
});

describe("Rest Timer controls on a narrow screen", () => {
  /**
   * The Rest Timer's row: whether it is one line that holds the countdown and the controls alone, which keeps every control
   * on a narrow screen without wrapping, and what is in it. Each control is then checked where it is drawn in the footer:
   * a fixed 56 dp wide, in the bottom third of the shortest screen (568 dp, over a 48 dp inset), on every width and text
   * size. footerLayout throws on a row that wraps or holds uneven shares.
   */
  const controls = () => {
    const row = screen.getByTestId("rest-timer-controls");
    const classes: string[] = row.props.className.split(" ");
    const buttons = within(row).getAllByRole("button");
    const names = buttons.map((b) => String(b.props.accessibilityLabel));
    for (const name of names) {
      for (const width of [320, 360, 412]) {
        for (const fontScale of [1, 1.3, 1.6, 2]) {
          const bounds = footerLayout(name, { width, fontScale });
          expect(bounds.width).toBe(56);
          expect(bounds.height).toBe(48);
          expect(bounds.topAboveBottom + 48).toBeLessThanOrEqual(568 / 3);
        }
      }
    }
    return {
      oneLine: classes.includes("flex-row") && !classes.includes("flex-wrap"),
      // The countdown and the controls, nothing else.
      // internals-ok: no query says "nothing else in the row"; any other child would make this count wrong.
      alone: row.children.length === buttons.length + 1,
      countdownInside: within(row).queryByTestId("rest-timer") !== null,
      buttons: names,
    };
  };
  const shared = (...buttons: string[]) => ({ oneLine: true, alone: true, countdownInside: true, buttons });
  const running = ["Pause rest", "Skip rest"];

  it("share one line during a prescribed rest, a resumed one and once it is over", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    expect(controls()).toEqual(shared(...running));
    await first.unmount();
    await openSession(api, session.id);
    expect(controls()).toEqual(shared(...running));
    await advance(150);
    expect(controls()).toEqual(shared("Close the Rest Timer"));
  });

  it("share one line during a freestyle rest", async () => {
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Curl");
    await openSession(api, session.id);
    await recordSet("Curl");
    expect(controls()).toEqual(shared(...running));
  });
});
