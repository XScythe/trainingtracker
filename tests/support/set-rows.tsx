import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { AppDataProvider } from "../../src/components/AppDataProvider";
import { SessionScreen } from "../../src/components/SessionScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../../src/data/api";
import { openTestDatabase } from "../../src/data/testing";
import type { LoadType } from "../../src/domain/exercise-enrichment";
import { presetSettings } from "../../src/domain/gym-profile";
import { measureFor, measured } from "../../src/domain/set-prescription";
import { kg } from "../../src/domain/units";
import { showAllSets } from "./whole-plan";

const exercise = (loadType: LoadType, unilateral: boolean, name = "Lift"): BundledExercise => ({
  id: name,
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
  unilateral,
  cues: [],
});

export interface Plan {
  loadType?: LoadType;
  unilateral?: boolean;
  /** The Set Prescription's sets; null for an Exercise added freestyle. */
  sets?: number | null;
  /** Hard Sets already logged in the Session, on each side when unilateral. */
  done?: number;
  /** Last Session's sets as `[loadKg, amount]`, for PREVIOUS. */
  history?: readonly [number | null, number][];
  /** A second Exercise, "Other", after it in a freestyle Session. */
  other?: boolean;
  /** "Lift" in a Superset with "Other"; needs a Set Prescription. */
  superset?: boolean;
}

/** The live Session of one Exercise, "Lift". */
export const openLift = async ({
  loadType = "external",
  unilateral = false,
  sets = 3,
  done = 0,
  history = [],
  other = false,
  superset = false,
}: Plan = {}) => {
  const api = createAppDataApi(openTestDatabase(), [exercise(loadType, unilateral), exercise(loadType, unilateral, "Other")]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("home-dumbbells"));
  const measure = measureFor(loadType);
  const sides = unilateral ? (["left", "right"] as const) : [null];
  const record = (id: string, loadKg: number | null, amount: number, side: "left" | "right" | null) =>
    api.recordSetLog(id, {
      setType: "working",
      ...measured(measure, { amount }),
      loadKg: loadType === "distance" || loadKg === null ? null : kg(loadKg),
      rir: null,
      side,
    });
  const start = () => {
    if (sets === null) {
      const session = api.startSession();
      api.addSessionExercise(session.id, "Lift");
      if (other) api.addSessionExercise(session.id, "Other");
      return api.getSession(session.id)!;
    }
    const program = api.createProgram({ name: "P", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Day");
    const slot = api.addExerciseSlot(template.id, "Lift");
    api.updateSetPrescription(slot.id, { ...slot, sets });
    if (superset) api.groupSuperset(template.id, [slot.id, api.addExerciseSlot(template.id, "Other").id]);
    return api.startSession({ workoutTemplateId: template.id });
  };
  if (history.length > 0) {
    // A day ago: last performance is the one that started before this Session did.
    const clock = jest.spyOn(Date, "now").mockReturnValue(Date.now() - 86_400_000);
    const past = start();
    for (const [i, [loadKg, amount]] of history.entries()) record(past.exercises[0].id, loadKg, amount, sides[i % sides.length]);
    api.finishSession(past.id);
    clock.mockRestore();
  }
  const session = start();
  for (let i = 0; i < done; i++) for (const side of sides) record(session.exercises[0].id, 20, measure === "km" ? 1 : 8, side);
  await show(api, session.id);
  return { api, sessionId: session.id };
};

export const show = async (api: AppDataApi, sessionId: string) => {
  await render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
  await showAllSets();
};

export const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
export const field = (name: string) => screen.getByLabelText(name);
export const type = (label: string, text: string) => fireEvent.changeText(field(label), text);
export const choose = async (number: number, ...choices: string[]) => {
  await press(`Options set ${number} Lift`);
  for (const choice of choices) await fireEvent.press(screen.getByRole("radio", { name: `${choice} set ${number} Lift` }));
  await press(`Done set ${number} Lift`);
};
export const logLongPress = async (number: number) => {
  await fireEvent(screen.getByRole("button", { name: new RegExp(`^Logged set ${number} Lift:`) }), "longPress");
};

/** How many rows the table has, logged and still to log. */
export const rowCount = () => screen.queryAllByRole("button", { name: /^Options set \d+ Lift$/ }).length;

/**
 * The table as it reads: a row per set, "label load×amount" and " ✓" once logged, e.g. "2 R 40×8 ✓". The load is left
 * out for an Exercise without a load column.
 */
export const expectTable = (rows: string[]) => {
  expect(rowCount()).toBe(rows.length);
  for (const [i, row] of rows.entries()) {
    const number = i + 1;
    const [, label, load, amount, logged] = /^(.+?) (?:([^ ×]*)×)?([^ ×]*)( ✓)?$/.exec(row)!;
    expect(screen.getByRole("button", { name: `Options set ${number} Lift` })).toHaveTextContent(label, { exact: true });
    if (load !== undefined) expect(field(`Load (kg) set ${number} Lift`)).toHaveDisplayValue(load);
    expect(field(`Reps set ${number} Lift`)).toHaveDisplayValue(amount);
    const check = new RegExp(`^${logged ? "Logged" : "Log"} set ${number} Lift(:|$)`);
    expect(within(screen.getByTestId("screen-body")).getByRole("button", { name: check })).toBeTruthy();
  }
};

/** Types a different load and reps into each row, so that each row can be told from the others. */
export const fill = async (...rows: [number: number, load: string, reps: string][]) => {
  for (const [number, load, reps] of rows) {
    await type(`Load (kg) set ${number} Lift`, load);
    await type(`Reps set ${number} Lift`, reps);
  }
};
