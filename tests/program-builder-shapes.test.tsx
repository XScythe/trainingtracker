import { fireEvent, render, screen } from "@testing-library/react-native";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import AddExerciseRoute from "../app/(tabs)/(train)/workout-templates/[id]/add-exercise";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ProgramsScreen } from "../src/components/ProgramsScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

// No pills in the Program Builder: nothing it draws, in any state, is fully rounded.

const mockRoute = { id: "" };

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useFocusEffect: () => undefined,
  Stack: { Screen: () => null },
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

type Node = { type: string; props: { className?: string; accessibilityLabel?: string }; children: (Node | string)[] | null };

/** Everything drawn fully rounded, by its accessible name or its classes. */
const pills = () => {
  const found: string[] = [];
  const visit = (node: Node | string) => {
    if (typeof node === "string") return;
    const { className = "", accessibilityLabel } = node.props;
    if (className.split(/\s+/).includes("rounded-full")) found.push(accessibilityLabel ?? className);
    // internals-ok: a shape is in no role, label or text; only the drawn tree says that nothing in a state is a pill.
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of [screen.toJSON() as Node | Node[] | null].flat()) if (node) visit(node);
  return found;
};

const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const dismiss = () => fireEvent(screen.getAllByTestId("bottom-sheet").at(-1)!, "requestClose");
/** The state on screen: what is fully rounded in it, and whether `shows`, which only that state has, is really there. */
const state = (shows: string) => ({
  there: screen.queryAllByText(shows).length + screen.queryAllByLabelText(shows).length > 0,
  pills: pills(),
});
const CLEAN = { there: true, pills: [] };

const planned = () => {
  const api = createAppDataApi(openTestDatabase(), [bench]);
  const program = api.createProgram({ name: "Legs", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(template.id, "bench");
  api.addExerciseSlot(template.id, "bench");
  return { api, program, template };
};

it("sees a pill where there is one", async () => {
  const { api } = planned();
  const { Button } = jest.requireActual("../src/components/ui/Button");
  await show(api, <Button label="Round" onPress={() => {}} />);
  expect(pills()).toEqual(["Round"]);
});

it("draws none on the Programs list, its form, menus and sheets", async () => {
  await show(createAppDataApi(openTestDatabase(), []), <ProgramsScreen />);
  expect(state("New Program")).toEqual(CLEAN);
  await press("New Program");
  expect(state("Create Program")).toEqual(CLEAN);
  await press("Goal Profile: Hypertrophy");
  expect(state("Fat Loss")).toEqual(CLEAN);
  await screen.unmount();

  await show(planned().api, <ProgramsScreen />);
  await press("More options Legs");
  expect(state("Rename Legs")).toEqual(CLEAN);
  await press("Rename Legs");
  expect(state("Save name")).toEqual(CLEAN);
  await type("Program name", "Peak");
  await dismiss();
  expect(state("Discard changes")).toEqual(CLEAN);
  await press("Discard changes");
  await press("More options Legs");
  await press("Delete Legs");
  expect(state("Undo")).toEqual(CLEAN);
});

it.each([null, "intermediate"] as const)(
  "draws none in a Program, its sheets or its Insights (Training Experience %s)",
  async (experience) => {
    const { api, program } = planned();
    if (experience) api.setTrainingExperience(experience);
    mockRoute.id = program.id;
    await show(api, <EditProgramRoute />);
    expect(state(experience ? "Hard Sets per week" : "Open Settings")).toEqual(CLEAN);
    await press("Add Workout Template");
    expect(state("Add")).toEqual(CLEAN);
    await dismiss();
    await press("Program name: Legs");
    expect(state("Save name")).toEqual(CLEAN);
    await dismiss();
    await press("More options Lower A");
    await press("Delete Lower A");
    expect(state("Undo")).toEqual(CLEAN);
  },
);

it("draws none in a Workout Template, its sheets or its Exercise picker", async () => {
  const { api, template } = planned();
  mockRoute.id = template.id;
  await show(api, <EditWorkoutTemplateRoute />);
  expect(state("Add Exercise")).toEqual(CLEAN);
  await fireEvent.press(screen.getAllByRole("button", { name: "Bench Press" })[0]);
  expect(state("Increase Sets")).toEqual(CLEAN);
  expect(state("Save Set Prescription")).toEqual(CLEAN);
  await press("Rest: 4:00");
  expect(state("10:00")).toEqual(CLEAN);
  await dismiss();
  await type("Sets", "0");
  expect(state("Decrease Sets")).toEqual(CLEAN);
  await dismiss();
  expect(state("Discard changes")).toEqual(CLEAN);
  await press("Discard changes");
  await fireEvent.press(screen.getAllByRole("button", { name: "More options Bench Press" })[0]);
  await press("Delete Bench Press");
  expect(state("Undo")).toEqual(CLEAN);
  await screen.unmount();

  await show(api, <AddExerciseRoute />);
  expect(state("Search exercises")).toEqual(CLEAN);
});
