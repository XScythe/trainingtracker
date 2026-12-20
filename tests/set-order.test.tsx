import { render, screen } from "@testing-library/react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { SessionScreen } from "../src/components/SessionScreen";
import type { AppDataApi } from "../src/data/api";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { choose, expectTable, field, logLongPress, openLift, press, rowCount, type } from "./support/set-rows";

jest.mock("expo-router", () => ({ useFocusEffect: () => undefined, useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("../src/notifications/rest-notification", () => ({
  alertRestOver: jest.fn(async () => undefined),
  canAlertOnTime: jest.fn(async () => true),
  cancelRestEnd: jest.fn(async () => undefined),
  requestExactAlarmAccess: jest.fn(async () => undefined),
  scheduleRestEnd: jest.fn(async () => undefined),
}));
jest.setTimeout(60000);

const reopen = async (api: AppDataApi, sessionId: string) => {
  await screen.unmount();
  await render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
};

const AMOUNT: Record<LoadType, string> = {
  external: "Reps",
  bodyweight: "Reps",
  assisted: "Reps",
  time: "Seconds",
  distance: "Distance (km)",
};
const LOAD: Partial<Record<LoadType, string>> = {
  external: "Load (kg)",
  bodyweight: "Added load (kg)",
  assisted: "Assistance (kg)",
  time: "Load (kg)",
};

const CASES = (Object.keys(AMOUNT) as LoadType[]).flatMap((loadType) => [false, true].map((unilateral) => ({ loadType, unilateral })));

describe.each(CASES)("the order of $loadType sets, unilateral $unilateral", ({ loadType, unilateral }) => {
  /** Types the amount, and the load for a Load Type with one, into each row. */
  const enter = async (...rows: [number: number, value: string][]) => {
    for (const [number, value] of rows) {
      const load = LOAD[loadType];
      if (load) await type(`${load} set ${number} Lift`, value);
      await type(`${AMOUNT[loadType]} set ${number} Lift`, value);
    }
  };
  const amounts = (...expected: string[]) => {
    for (const [i, value] of expected.entries()) expect(field(`${AMOUNT[loadType]} set ${i + 1} Lift`)).toHaveDisplayValue(value);
  };
  it("is the table's on resume and in the next Session's PREVIOUS and its copy", async () => {
    const { api, sessionId } = await openLift({ loadType, unilateral, sets: 2 });
    await enter([1, "11"], [2, "22"]);
    await press("Log set 2 Lift");
    await press("Log set 1 Lift");
    await reopen(api, sessionId);
    amounts("11", "22");
    api.finishSession(sessionId);

    await screen.unmount();
    const program = api.listPrograms()[0];
    const next = api.startSession({ workoutTemplateId: api.listWorkoutTemplates(program.id)[0].id });
    await render(
      <AppDataProvider api={api}>
        <SessionScreen sessionId={next.id} />
      </AppDataProvider>,
    );
    const previous = () => screen.getAllByRole("button", { name: /^Previous set \d+ Lift:/ });
    expect(previous()[0]).toHaveAccessibleName(/\b11 /);
    expect(previous()[1]).toHaveAccessibleName(/\b22 /);
    await press(String(previous()[0].props.accessibilityLabel));
    amounts("11");
  });

  it("keeps a later row in its place on resume while the rows before it are still to log", async () => {
    const { api, sessionId } = await openLift({ loadType, unilateral, sets: 3 });
    await enter([3, "33"]);
    await press("Log set 3 Lift");
    await reopen(api, sessionId);
    expect(screen.getByRole("button", { name: /^Logged set 3 Lift:/ })).toHaveAccessibleName(/\b33 /);
    expect(screen.getByRole("button", { name: "Log set 1 Lift" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log set 2 Lift" })).toBeTruthy();
    for (const [i, label] of (unilateral ? ["1 L", "1 R", "2 L"] : ["1", "2", "3"]).entries()) {
      expect(screen.getByRole("button", { name: `Options set ${i + 1} Lift` })).toHaveTextContent(label, { exact: true });
    }
  });
});

describe("a set's place on resume after the table changes", () => {
  const rows = async () => {
    const opened = await openLift();
    for (const [number, value] of [
      [1, "31"],
      [2, "32"],
      [3, "33"],
    ] as const) {
      await type(`Load (kg) set ${number} Lift`, value);
      await type(`Reps set ${number} Lift`, String(number));
    }
    return opened;
  };

  it("is the one it reads at after a set before it is deleted", async () => {
    const { api, sessionId } = await rows();
    await press("Log set 1 Lift");
    await press("Log set 3 Lift");
    await logLongPress(1);
    await press("Delete set 1 Lift");
    await reopen(api, sessionId);
    expect(screen.getByRole("button", { name: /^Logged set 2 Lift:/ })).toHaveAccessibleName(/33 kg/);
  });

  it("is its old one after the deletion is undone", async () => {
    const { api, sessionId } = await rows();
    await press("Log set 3 Lift");
    await press("Log set 1 Lift");
    await logLongPress(1);
    await press("Delete set 1 Lift");
    await press("Undo");
    await reopen(api, sessionId);
    expect(screen.getByRole("button", { name: /^Logged set 1 Lift:/ })).toHaveAccessibleName(/31 kg/);
    expect(screen.getByRole("button", { name: /^Logged set 3 Lift:/ })).toHaveAccessibleName(/33 kg/);
    expect(rowCount()).toBe(3);
  });

  it("is after the warm-ups inserted once a later row was logged", async () => {
    const { api, sessionId } = await openLift();
    await type("Load (kg) set 3 Lift", "60");
    await type("Reps set 3 Lift", "3");
    await type("Load (kg) set 1 Lift", "60");
    await press("Options Lift");
    await press("Warm-up Lift");
    await press("Insert warm-ups Lift");
    const warmUps = screen.getAllByTestId("set-log").length;
    await press(`Log set ${warmUps + 3} Lift`);
    await reopen(api, sessionId);
    expect(rowCount()).toBe(warmUps + 3);
    expect(screen.getByRole("button", { name: new RegExp(`^Logged set ${warmUps + 3} Lift:`) })).toHaveAccessibleName(/3 reps/);
    expect(screen.getByRole("button", { name: `Log set ${warmUps + 1} Lift` })).toBeTruthy();
  });

  it("stays with a warm-up logged after the set below it", async () => {
    const { api, sessionId } = await rows();
    await choose(1, "Warm-up");
    await press("Log set 2 Lift");
    await press("Log set 1 Lift");
    await reopen(api, sessionId);
    expect(screen.getByRole("button", { name: /^Logged set 1 Lift:/ })).toHaveAccessibleName(/31 kg.*warm-up/);
    expect(screen.getByRole("button", { name: /^Logged set 2 Lift:/ })).toHaveAccessibleName(/32 kg/);
  });

  it("keeps the order of sets added by hand to a freestyle Exercise", async () => {
    const { api, sessionId } = await openLift({ sets: null });
    await press("+ Add set Lift");
    for (const [number, reps] of [
      [1, "11"],
      [2, "22"],
    ] as const) {
      await type(`Load (kg) set ${number} Lift`, "40");
      await type(`Reps set ${number} Lift`, reps);
    }
    await press("Log set 2 Lift");
    await press("Log set 1 Lift");
    await reopen(api, sessionId);
    expect(field("Reps set 1 Lift")).toHaveDisplayValue("11");
    expect(field("Reps set 2 Lift")).toHaveDisplayValue("22");
  });

  it("does not make the set logged last read as the one just logged", async () => {
    await openLift();
    await type("Load (kg) set 3 Lift", "33");
    await type("Reps set 3 Lift", "3");
    await press("Log set 3 Lift");
    await type("Load (kg) set 1 Lift", "31");
    await type("Reps set 1 Lift", "1");
    await press("Log set 1 Lift");
    expect(field("Reps set 2 Lift")).toHaveDisplayValue("1");
    expectTable(["1 31×1 ✓", "2 31×1", "3 33×3 ✓"]);
  });
});
