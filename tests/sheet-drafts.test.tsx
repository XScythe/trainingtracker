import { fireEvent, render, screen } from "@testing-library/react-native";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import ProgramsRoute from "../app/(tabs)/(train)/programs/index";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

// Android back and a tap above a sheet close it only while nothing in it would be lost: with a typed draft they ask, and
// only "Discard changes" throws it away. Every sheet of the Program Builder that holds one, closed both ways.

const mockRoute = { id: "" };

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useFocusEffect: () => undefined,
  // The navigator's header, which shows the screen's own actions.
  Stack: {
    Screen: ({ options }: { options: { headerRight?: (props: object) => React.ReactNode } }) => options.headerRight?.({}) ?? null,
  },
}));
jest.setTimeout(60000);

const bench: BundledExercise = {
  id: "bench",
  name: "Bench Press",
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: ["Press."],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));

/** A Program "Legs" with the Workout Template "Lower A" holding one slot. */
const planned = () => {
  const api = createAppDataApi(openTestDatabase(), [bench]);
  const program = api.createProgram({ name: "Legs", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(template.id, "bench");
  return { api, program, template };
};
type Planned = ReturnType<typeof planned>;
const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);

type Sheet = {
  sheet: string;
  open: (ctx: Planned) => Promise<unknown>;
  /** The field typed into, what it holds when the sheet opens, and what is typed. */
  field: string;
  initial: string;
  typed: string;
  save: string;
  /** What the field edits, as stored. */
  stored: (ctx: Planned) => unknown;
};

const openProgram = async ({ api, program }: Planned) => {
  mockRoute.id = program.id;
  await show(api, <EditProgramRoute />);
};
const openSlot = async ({ api, template }: Planned) => {
  mockRoute.id = template.id;
  await show(api, <EditWorkoutTemplateRoute />);
  await press("Bench Press");
};
const prescription = ({ api, template }: Planned) => api.listExerciseSlots(template.id);
const slotField = (field: string, initial: string, typed: string): Sheet => ({
  sheet: `Set Prescription, ${field}`,
  open: openSlot,
  field,
  initial,
  typed,
  save: "Save Set Prescription",
  stored: prescription,
});

const SHEETS: Sheet[] = [
  {
    sheet: "rename a Program from the Programs list",
    open: async ({ api }) => {
      await show(api, <ProgramsRoute />);
      await press("More options Legs");
      await press("Rename Legs");
    },
    field: "Program name",
    initial: "Legs",
    typed: "Peak",
    save: "Save name",
    stored: ({ api }) => api.listPrograms(),
  },
  {
    sheet: "rename a Program from inside it",
    open: async (ctx) => {
      await openProgram(ctx);
      await press("Rename Program");
    },
    field: "Program name",
    initial: "Legs",
    typed: "Peak",
    save: "Save name",
    stored: ({ api }) => api.listPrograms(),
  },
  {
    sheet: "new Workout Template",
    open: async (ctx) => {
      await openProgram(ctx);
      await press("Add Workout Template");
    },
    field: "Workout Template name",
    initial: "",
    typed: "Upper A",
    save: "Add",
    stored: ({ api, program }) => api.listWorkoutTemplates(program.id),
  },
  {
    sheet: "rename a Workout Template",
    open: async (ctx) => {
      await openProgram(ctx);
      await press("More options Lower A");
      await press("Rename Lower A");
    },
    field: "Workout Template name",
    initial: "Lower A",
    typed: "Legs A",
    save: "Save name",
    stored: ({ api, program }) => api.listWorkoutTemplates(program.id),
  },
  slotField("Sets", "3", "5"),
  slotField("Min reps", "3", "4"),
  slotField("Max reps", "8", "9"),
  slotField("Reps to leave (RIR)", "", "2"),
  slotField("Target load (kg)", "", "60"),
];

const DISMISSALS: [dismissal: string, run: () => Promise<unknown>][] = [
  ["Android back", () => fireEvent(screen.getByTestId("bottom-sheet"), "requestClose")],
  ["a tap above the sheet", () => press("Close")],
];
const CASES = SHEETS.flatMap((sheet) => DISMISSALS.map(([dismissal, dismiss]) => ({ ...sheet, dismissal, dismiss })));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const expectClosed = () => expect(screen.queryByTestId("bottom-sheet")).toBeNull();

describe.each(CASES)("$sheet, $dismissal", ({ open, field, initial, typed, save, stored, dismiss }) => {
  it("keeps a typed draft, asking before it is thrown away", async () => {
    const ctx = planned();
    const before = stored(ctx);
    await open(ctx);
    expect(screen.getByLabelText(field)).toHaveDisplayValue(initial);
    await type(field, typed);
    expect(screen.queryByText("Unsaved changes.")).toBeNull();
    // Dismissed as often as it may be, the sheet stays with what was typed.
    for (let times = 0; times < 2; times++) {
      await dismiss();
      expect(screen.getByLabelText(field)).toHaveDisplayValue(typed);
      expect(screen.getByText("Unsaved changes.")).toBeTruthy();
    }
    expect(stored(ctx)).toEqual(before);

    await press("Discard changes");
    expectClosed();
    expect(stored(ctx)).toEqual(before);
  });

  it("still saves the draft it kept", async () => {
    const ctx = planned();
    const before = stored(ctx);
    await open(ctx);
    await type(field, typed);
    await dismiss();
    await press(save);
    expectClosed();
    expect(stored(ctx)).not.toEqual(before);
  });

  it("closes at once with nothing changed, or with the change taken back", async () => {
    const ctx = planned();
    await open(ctx);
    await dismiss();
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    await screen.unmount();

    await open(ctx);
    await type(field, typed);
    await type(field, initial);
    await dismiss();
    expectClosed();
  });
});
