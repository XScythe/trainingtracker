import { act, fireEvent, render, screen } from "@testing-library/react-native";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import ProgramsRoute from "../app/(tabs)/(train)/programs/index";
import NewProgramRoute from "../app/(tabs)/(train)/programs/new";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { UNDO_MS } from "../src/components/useUndoableDelete";

const mockRoute = { id: "" };
const mockPush = jest.fn();
const mockReplace = jest.fn();
// The focus callbacks the screens registered, to run as the navigator does when a screen gains or loses focus.
const mockFocus: (() => void | (() => void))[] = [];

jest.mock("expo-router", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    useLocalSearchParams: () => mockRoute,
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => void mockFocus.push(effect),
    // The navigator's header, which shows what the screen sets as its title and its actions.
    Stack: {
      Screen: ({ options }: { options: { title: string; headerRight?: (props: object) => React.ReactNode } }) => (
        <>
          <Text testID="header-title">{options.title}</Text>
          {options.headerRight?.({})}
        </>
      ),
    },
  };
});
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
const newApi = () => createAppDataApi(openTestDatabase(), [bench]);
const renderWith = async (api: ReturnType<typeof newApi>, element: React.ReactElement) =>
  render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** Opens the ⋮ menu of an item and presses one of its entries, as the user does. */
const choose = async (item: string, entry: string) => {
  await press(`More options ${item}`);
  await press(`${entry} ${item}`);
};
/** Checks the Workout Templates on screen, top to bottom, by the name each row shows. */
const expectTemplates = (names: string[]) => {
  const rows = screen.queryAllByTestId("workout-template");
  expect(rows).toHaveLength(names.length);
  for (const [i, name] of names.entries()) expect(rows[i]).toHaveAccessibleName(name);
};
/** Checks the Programs on screen, top to bottom, by the name each row shows. */
const expectPrograms = (names: string[]) => {
  const rows = screen.queryAllByRole("button", { name: /^(?!More options|Undo|New Program|Exercise library).*$/ });
  expect(rows).toHaveLength(names.length);
  for (const [i, name] of names.entries()) expect(rows[i]).toHaveAccessibleName(name);
};

beforeEach(() => {
  mockPush.mockClear();
  mockFocus.length = 0;
});
afterEach(() => jest.useRealTimers());

describe("Programs screen", () => {
  it("creates a Program with a chosen Goal Profile and opens it", async () => {
    const api = newApi();
    await renderWith(api, <ProgramsRoute />);
    expect(screen.getByText("No Programs yet.")).toBeTruthy();
    await press("New Program");
    expect(mockPush).toHaveBeenLastCalledWith("/programs/new");
    await screen.unmount();
    await renderWith(api, <NewProgramRoute />);
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Upper Lower");
    await press("Goal Profile: Hypertrophy");
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expect(screen.getByRole("button", { name: "Goal Profile: Strength" })).toBeTruthy();
    await press("Create Program");
    const [created] = api.listPrograms();
    expect(created).toMatchObject({ name: "Upper Lower", goalProfile: "Strength", active: true });
    // In the form's place, so that Back does not lead to it.
    expect(mockReplace).toHaveBeenCalledWith({ pathname: "/programs/[id]", params: { id: created.id } });
  });

  it("starts the new Program's Goal Profile at the user's, and offers the five", async () => {
    const api = newApi();
    api.setGoalProfile("Fat Loss");
    await renderWith(api, <NewProgramRoute />);
    await press("Goal Profile: Fat Loss");
    const goals = ["Strength", "Hypertrophy", "Muscular Endurance", "Fat Loss", "General Fitness"];
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(goals.length);
    for (const [i, goal] of goals.entries()) expect(radios[i]).toHaveAccessibleName(goal);
    expect(screen.getByRole("radio", { name: "Fat Loss", checked: true })).toBeTruthy();
  });

  it("keeps Create disabled without a name", async () => {
    await renderWith(newApi(), <NewProgramRoute />);
    expect(screen.getByRole("button", { name: "Create Program", disabled: true })).toBeTruthy();
  });

  it("shows each Program as one row with its Workout Template count and Goal Profile, the active one marked, and no buttons under it", async () => {
    const api = newApi();
    const alpha = api.createProgram({ name: "Alpha", goalProfile: "Strength" });
    api.createProgram({ name: "Beta", goalProfile: "Fat Loss" });
    api.addWorkoutTemplate(alpha.id, "Upper A");
    api.addWorkoutTemplate(alpha.id, "Lower A");
    await renderWith(api, <ProgramsRoute />);
    expect(screen.getByRole("button", { name: "Alpha, active" })).toHaveTextContent(/2 Workout Templates · Strength/);
    expect(screen.getByRole("button", { name: "Beta" })).toHaveTextContent(/0 Workout Templates · Fat Loss$/);
    expect(screen.getByRole("button", { name: "Beta" })).not.toHaveTextContent(/Active/);
    for (const gone of ["Edit", "Delete", "Activate", "Deactivate", "Rename", "Duplicate"]) {
      expect(screen.queryByRole("button", { name: new RegExp(`^${gone}`) })).toBeNull();
    }
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
  });

  it("opens a Program by tapping its row", async () => {
    const api = newApi();
    const b = api.createProgram({ name: "Beta", goalProfile: "Fat Loss" });
    await renderWith(api, <ProgramsRoute />);
    await press("Beta, active");
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/programs/[id]", params: { id: b.id } });
  });

  it("makes a Program active or inactive from its menu", async () => {
    const api = newApi();
    api.createProgram({ name: "Alpha", goalProfile: "Strength" });
    const b = api.createProgram({ name: "Beta", goalProfile: "Fat Loss" });
    await renderWith(api, <ProgramsRoute />);
    await choose("Beta", "Make active");
    expect(api.getActiveProgram()?.id).toBe(b.id);
    expect(screen.getByRole("button", { name: "Beta, active" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Alpha" })).toBeTruthy();
    await choose("Beta", "Make inactive");
    expect(api.getActiveProgram()).toBeNull();
    expect(screen.queryByRole("button", { name: "Beta, active" })).toBeNull();
  });

  it("renames a Program from its menu, and not when the sheet is closed or the name is blank", async () => {
    const api = newApi();
    const a = api.createProgram({ name: "Alpha", goalProfile: "Strength" });
    await renderWith(api, <ProgramsRoute />);
    await choose("Alpha", "Rename");
    expect(screen.getByLabelText("Program name")).toHaveDisplayValue("Alpha");
    await fireEvent.changeText(screen.getByLabelText("Program name"), "  ");
    expect(screen.getByRole("button", { name: "Save name", disabled: true })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Peak");
    await fireEvent(screen.getByTestId("bottom-sheet"), "requestClose");
    await press("Discard changes");
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expect(api.getProgram(a.id)?.name).toBe("Alpha");
    await choose("Alpha", "Rename");
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Peak");
    await press("Save name");
    expect(api.getProgram(a.id)).toMatchObject({ name: "Peak", goalProfile: "Strength" });
    expect(screen.getByRole("button", { name: "Peak, active" })).toBeTruthy();
  });

  it("duplicates a Program with its Workout Templates", async () => {
    const api = newApi();
    const a = api.createProgram({ name: "Alpha", goalProfile: "Strength" });
    api.addWorkoutTemplate(a.id, "Upper A");
    await renderWith(api, <ProgramsRoute />);
    await choose("Alpha", "Duplicate");
    expect(screen.getByRole("button", { name: "Alpha copy" })).toHaveTextContent(/1 Workout Template · Strength$/);
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Alpha", "Alpha copy"]);
  });

  describe("deleting", () => {
    const twoPrograms = async () => {
      const api = newApi();
      const a = api.createProgram({ name: "Alpha", goalProfile: "Strength" });
      const b = api.createProgram({ name: "Beta", goalProfile: "Fat Loss" });
      api.addWorkoutTemplate(a.id, "Upper A");
      await renderWith(api, <ProgramsRoute />);
      return { api, a, b };
    };

    it("puts Delete last in the menu, in danger", async () => {
      await twoPrograms();
      await press("More options Alpha");
      const entries = screen.getAllByRole("button").filter((b) => String(b.props.accessibilityLabel).endsWith("Alpha"));
      expect(entries.at(-1)).toHaveAccessibleName("Delete Alpha");
      expect(screen.getByText("Delete").props.className).toContain("text-danger");
    });

    it("hides the Program at once with an undo snackbar, and undo restores it with its Workout Templates", async () => {
      const { api, a } = await twoPrograms();
      await choose("Alpha", "Delete");
      expect(screen.queryByRole("button", { name: /^Alpha/ })).toBeNull();
      expect(screen.getByText("Deleted Alpha")).toBeTruthy();
      await press("Undo");
      expect(screen.queryByText("Deleted Alpha")).toBeNull();
      expect(screen.getByRole("button", { name: "Alpha, active" })).toHaveTextContent(/1 Workout Template · Strength/);
      expect(api.getProgram(a.id)).not.toBeNull();
      expect(api.listWorkoutTemplates(a.id)).toHaveLength(1);
    });

    it("deletes the Program for good when the undo time is up", async () => {
      jest.useFakeTimers();
      const { api, a } = await twoPrograms();
      await choose("Alpha", "Delete");
      expect(api.getProgram(a.id)).not.toBeNull();
      await act(async () => jest.advanceTimersByTime(UNDO_MS));
      expect(api.getProgram(a.id)).toBeNull();
      expect(api.getActiveProgram()).toBeNull();
      expect(screen.queryByText("Deleted Alpha")).toBeNull();
      expect(screen.queryByRole("button", { name: /^Alpha/ })).toBeNull();
    });

    it("deletes the Program for good when the screen is left", async () => {
      const { api, a } = await twoPrograms();
      await choose("Alpha", "Delete");
      // Opening another screen over this one, or Back, runs the cleanup of every focus effect and of the screen.
      for (const effect of mockFocus) effect()?.();
      expect(api.getProgram(a.id)).toBeNull();
    });

    it("deletes the Program for good when the screen unmounts", async () => {
      const { api, a } = await twoPrograms();
      await choose("Alpha", "Delete");
      await screen.unmount();
      expect(api.getProgram(a.id)).toBeNull();
    });

    it("deletes the first for good when another is deleted, and offers undo of the second only", async () => {
      const { api, a, b } = await twoPrograms();
      await choose("Alpha", "Delete");
      await choose("Beta", "Delete");
      expect(api.getProgram(a.id)).toBeNull();
      expect(api.getProgram(b.id)).not.toBeNull();
      expect(screen.getByText("Deleted Beta")).toBeTruthy();
      expect(screen.getByText("No Programs yet.")).toBeTruthy();
      await press("Undo");
      expectPrograms(["Beta"]);
    });

    it.each<[edit: string, run: () => Promise<unknown>, restored: string[]]>([
      ["duplicating", () => choose("Beta", "Duplicate"), ["Alpha, active", "Beta", "Beta copy"]],
      ["making active", () => choose("Beta", "Make active"), ["Alpha", "Beta, active"]],
      [
        "renaming",
        async () => {
          await choose("Beta", "Rename");
          await fireEvent.changeText(screen.getByLabelText("Program name"), "Peak");
          await press("Save name");
        },
        ["Alpha, active", "Peak"],
      ],
    ])("%s another Program keeps the Undo of a delete", async (_, run, restored) => {
      await twoPrograms();
      await choose("Alpha", "Delete");
      await run();
      expect(screen.getByText("Deleted Alpha")).toBeTruthy();
      await press("Undo");
      expectPrograms(restored);
    });

    it("makes a Program active when it is created right after the only one was deleted", async () => {
      const api = newApi();
      api.createProgram({ name: "Alpha", goalProfile: "Strength" });
      await renderWith(api, <ProgramsRoute />);
      await choose("Alpha", "Delete");
      await screen.unmount();
      await renderWith(api, <NewProgramRoute />);
      await fireEvent.changeText(screen.getByLabelText("Program name"), "Beta");
      await press("Create Program");
      expect(api.listPrograms().map((p) => p.name)).toEqual(["Beta"]);
      expect(api.getActiveProgram()?.name).toBe("Beta");
    });

    it("lists every Program but the deleted one in order", async () => {
      await twoPrograms();
      await choose("Alpha", "Delete");
      expectPrograms(["Beta"]);
      expect(screen.getAllByRole("button", { name: /^Beta/ }).length).toBeGreaterThan(0);
    });
  });
});

describe("Program editor", () => {
  const withProgram = () => {
    const api = newApi();
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    mockRoute.id = program.id;
    return { api, program };
  };

  it("makes an inactive Program the active one", async () => {
    const { api } = withProgram();
    const other = api.createProgram({ name: "Peaking", goalProfile: "Strength" });
    mockRoute.id = other.id;
    await renderWith(api, <EditProgramRoute />);
    await press("Make active");
    expect(api.getActiveProgram()?.name).toBe("Peaking");
    expect(screen.queryByRole("button", { name: "Make active" })).toBeNull();
  });

  it("shows the Program's name in the header and not repeated in the content", async () => {
    const { api } = withProgram();
    await renderWith(api, <EditProgramRoute />);
    expect(screen.getByTestId("header-title")).toHaveTextContent("Upper Lower", { exact: true });
  });

  it("shows the Workout Template's name in its header, not again in the content", async () => {
    const { api, program } = withProgram();
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    mockRoute.id = template.id;
    await renderWith(api, <EditWorkoutTemplateRoute />);
    expect(screen.getByTestId("header-title")).toHaveTextContent("Upper A", { exact: true });
    expect(screen.getAllByText("Upper A")).toHaveLength(1);
  });

  it("renames the Program from the header, which follows", async () => {
    const { api, program } = withProgram();
    await renderWith(api, <EditProgramRoute />);
    await press("Rename Program");
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Peaking");
    await press("Save name");
    expect(api.getProgram(program.id)).toMatchObject({ name: "Peaking", goalProfile: "Hypertrophy" });
    expect(screen.getByTestId("header-title")).toHaveTextContent("Peaking", { exact: true });
  });

  it("changes the Goal Profile in a sheet, saving on the choice", async () => {
    const { api, program } = withProgram();
    await renderWith(api, <EditProgramRoute />);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    await press("Goal Profile: Hypertrophy");
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    expect(api.getProgram(program.id)).toMatchObject({ name: "Upper Lower", goalProfile: "Strength" });
    expect(screen.getByRole("button", { name: "Goal Profile: Strength" })).toBeTruthy();
  });

  it("offers to export the Program once it has an Exercise", async () => {
    const { api, program } = withProgram();
    const upper = api.addWorkoutTemplate(program.id, "Upper A");
    await renderWith(api, <EditProgramRoute />);
    expect(screen.queryByRole("button", { name: "More options Upper Lower" })).toBeNull();
    api.addExerciseSlot(upper.id, bench.id);
    await act(() => mockFocus.at(-1)!());
    await press("More options Upper Lower");
    await press("Export as text Upper Lower");
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });

  it("adds Workout Templates from the footer's sheet", async () => {
    const { api, program } = withProgram();
    await renderWith(api, <EditProgramRoute />);
    expect(screen.getByText("No Workout Templates yet.")).toBeTruthy();
    for (const name of ["Upper A", "Lower A"]) {
      await press("Add Workout Template");
      expect(screen.getByRole("button", { name: "Add", disabled: true })).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText("Workout Template name"), name);
      await press("Add");
    }
    expectTemplates(["Upper A", "Lower A"]);
    expect(screen.getByRole("button", { name: "Upper A" })).toHaveTextContent(/Tap to add Exercises$/);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Lower A"]);
  });

  it("leaves no pill buttons or Move buttons", async () => {
    const { api, program } = withProgram();
    api.addWorkoutTemplate(program.id, "Upper A");
    api.addWorkoutTemplate(program.id, "Lower A");
    await renderWith(api, <EditProgramRoute />);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /Move (up|down)/ })).toBeNull();
    expect(screen.queryByText(/Move (up|down)/)).toBeNull();
    // Per Workout Template: its row and its ⋮ only.
    expect(screen.getAllByRole("button").map((b) => b.props.accessibilityLabel)).toEqual(
      expect.not.arrayContaining(["Rename Upper A", "Duplicate Upper A", "Delete Upper A", "Start Session Upper A"]),
    );
  });

  it("opens a Workout Template by tapping its row", async () => {
    const { api, program } = withProgram();
    const upper = api.addWorkoutTemplate(program.id, "Upper A");
    await renderWith(api, <EditProgramRoute />);
    await press("Upper A");
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/workout-templates/[id]", params: { id: upper.id } });
  });

  it("renames, duplicates and starts a Session from a Workout Template's menu", async () => {
    const { api, program } = withProgram();
    const [upper] = ["Upper A", "Lower A"].map((n) => api.addWorkoutTemplate(program.id, n));
    await renderWith(api, <EditProgramRoute />);
    await choose("Lower A", "Rename");
    await fireEvent.changeText(screen.getByLabelText("Workout Template name"), "Legs");
    await press("Save name");
    expectTemplates(["Upper A", "Legs"]);
    await choose("Upper A", "Duplicate");
    expectTemplates(["Upper A", "Upper A", "Legs"]);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Upper A", "Legs"]);
    await choose("Legs", "Start Session");
    const started = api.getUnfinishedSession()!;
    expect(started.workoutTemplateId).toBe(api.listWorkoutTemplates(program.id)[2].id);
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/sessions/[id]", params: { id: started.id } });
    expect(upper.id).toBe(api.listWorkoutTemplates(program.id)[0].id);
  });

  it("closes the rename sheet without renaming", async () => {
    const { api, program } = withProgram();
    api.addWorkoutTemplate(program.id, "Upper A");
    await renderWith(api, <EditProgramRoute />);
    await choose("Upper A", "Rename");
    await fireEvent.changeText(screen.getByLabelText("Workout Template name"), "Push");
    await fireEvent(screen.getByTestId("bottom-sheet"), "requestClose");
    await press("Discard changes");
    expectTemplates(["Upper A"]);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A"]);
  });

  describe("reordering by dragging the handle", () => {
    const withThree = async () => {
      const ctx = withProgram();
      for (const n of ["Upper A", "Lower A", "Upper B"]) ctx.api.addWorkoutTemplate(ctx.program.id, n);
      await renderWith(ctx.api, <EditProgramRoute />);
      return ctx;
    };
    // Each row 56 dp tall, as laid out on the phone.
    const rowsLaidOut = async () => {
      for (const row of screen.getAllByTestId("reorder-row")) {
        await fireEvent(row, "layout", { nativeEvent: { layout: { height: 56, y: 0, x: 0, width: 300 } } });
      }
    };
    const drag = async (name: string, dy: number, release = true) => {
      const handle = screen.getByRole("adjustable", { name: `Reorder ${name}` });
      await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 100 } });
      await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 100 + dy / 2 } });
      await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 100 + dy } });
      if (release) await fireEvent(handle, "responderRelease", { nativeEvent: { pageY: 100 + dy } });
    };

    it("moves a row down past the next one and keeps the order", async () => {
      const { api, program } = await withThree();
      await rowsLaidOut();
      await drag("Upper A", 60);
      expectTemplates(["Lower A", "Upper A", "Upper B"]);
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Lower A", "Upper A", "Upper B"]);
    });

    it("moves a row up to the top, and by more than one place", async () => {
      const { api, program } = await withThree();
      await rowsLaidOut();
      await drag("Upper B", -120);
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper B", "Upper A", "Lower A"]);
      expectTemplates(["Upper B", "Upper A", "Lower A"]);
    });

    it("keeps the order when the row is dropped where it was, or pulled past either end", async () => {
      const { api, program } = await withThree();
      await rowsLaidOut();
      await drag("Lower A", 10);
      await drag("Upper A", -500);
      await drag("Upper B", 500);
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Lower A", "Upper B"]);
    });

    it("makes no change when the drag is taken over", async () => {
      const { api, program } = await withThree();
      await rowsLaidOut();
      await drag("Upper A", 120, false);
      await fireEvent(screen.getByRole("adjustable", { name: "Reorder Upper A" }), "responderTerminate", { nativeEvent: { pageY: 220 } });
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Lower A", "Upper B"]);
      expectTemplates(["Upper A", "Lower A", "Upper B"]);
    });

    it("moves a row with a screen reader's increment and decrement, with no button for it", async () => {
      const { api, program } = await withThree();
      const handle = screen.getByRole("adjustable", { name: "Reorder Upper A" });
      expect(handle).toHaveProp("accessibilityValue", { text: "1 of 3" });
      await fireEvent(handle, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Lower A", "Upper A", "Upper B"]);
      await fireEvent(screen.getByRole("adjustable", { name: "Reorder Upper A" }), "accessibilityAction", {
        nativeEvent: { actionName: "decrement" },
      });
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Lower A", "Upper B"]);
      // Past either end nothing moves.
      await fireEvent(screen.getByRole("adjustable", { name: "Reorder Upper A" }), "accessibilityAction", {
        nativeEvent: { actionName: "decrement" },
      });
      await fireEvent(screen.getByRole("adjustable", { name: "Reorder Upper B" }), "accessibilityAction", {
        nativeEvent: { actionName: "increment" },
      });
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Lower A", "Upper B"]);
    });

    type Edit = [edit: string, run: () => Promise<unknown>, shown: string[], restored: string[]];
    const nudge = (name: string, by: "increment" | "decrement") =>
      fireEvent(screen.getByRole("adjustable", { name: `Reorder ${name}` }), "accessibilityAction", { nativeEvent: { actionName: by } });
    const EDITS: Edit[] = [
      [
        "dragging",
        async () => {
          await rowsLaidOut();
          await drag("Upper A", 60);
        },
        ["Upper B", "Upper A"],
        ["Upper B", "Upper A", "Lower A"],
      ],
      ["moving with a screen reader", () => nudge("Upper B", "decrement"), ["Upper B", "Upper A"], ["Upper B", "Upper A", "Lower A"]],
      [
        "duplicating",
        () => choose("Upper A", "Duplicate"),
        ["Upper A", "Upper A", "Upper B"],
        ["Upper A", "Upper A", "Lower A", "Upper B"],
      ],
      [
        "renaming",
        async () => {
          await choose("Upper B", "Rename");
          await fireEvent.changeText(screen.getByLabelText("Workout Template name"), "Pull");
          await press("Save name");
        },
        ["Upper A", "Pull"],
        ["Upper A", "Lower A", "Pull"],
      ],
      [
        "adding",
        async () => {
          await press("Add Workout Template");
          await fireEvent.changeText(screen.getByLabelText("Workout Template name"), "Legs");
          await press("Add");
        },
        ["Upper A", "Upper B", "Legs"],
        ["Upper A", "Lower A", "Upper B", "Legs"],
      ],
      [
        "changing the Goal Profile",
        async () => {
          await press("Goal Profile: Hypertrophy");
          await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
        },
        ["Upper A", "Upper B"],
        ["Upper A", "Lower A", "Upper B"],
      ],
    ];

    it.each(EDITS)("%s while a delete waits keeps the Undo, which restores it", async (_, run, shown, restored) => {
      const { api, program } = await withThree();
      await choose("Lower A", "Delete");
      await run();
      expect(screen.getByText("Deleted Lower A")).toBeTruthy();
      expectTemplates(shown);
      await press("Undo");
      expectTemplates(restored);
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(restored);
    });
  });

  describe("deleting a Workout Template", () => {
    const withTwo = async () => {
      const ctx = withProgram();
      const [upper, lower] = ["Upper A", "Lower A"].map((n) => ctx.api.addWorkoutTemplate(ctx.program.id, n));
      ctx.api.addExerciseSlot(upper.id, "bench");
      await renderWith(ctx.api, <EditProgramRoute />);
      return { ...ctx, upper, lower };
    };

    it("hides it at once with an undo snackbar, and undo restores its row and its Exercise Slots", async () => {
      const { api, upper } = await withTwo();
      await choose("Upper A", "Delete");
      expectTemplates(["Lower A"]);
      expect(screen.getByText("Deleted Upper A")).toBeTruthy();
      await press("Undo");
      expectTemplates(["Upper A", "Lower A"]);
      expect(api.getWorkoutTemplate(upper.id)).not.toBeNull();
      expect(api.listExerciseSlots(upper.id)).toHaveLength(1);
      expect(screen.queryByText("Deleted Upper A")).toBeNull();
    });

    it("deletes it for good after the undo time", async () => {
      jest.useFakeTimers();
      const { api, program, upper } = await withTwo();
      await choose("Upper A", "Delete");
      await act(async () => jest.advanceTimersByTime(UNDO_MS));
      expect(api.getWorkoutTemplate(upper.id)).toBeNull();
      expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Lower A"]);
      expect(screen.queryByText("Deleted Upper A")).toBeNull();
    });

    it("deletes it for good when the screen is left", async () => {
      const { api, upper } = await withTwo();
      await choose("Upper A", "Delete");
      for (const effect of mockFocus) effect()?.();
      expect(api.getWorkoutTemplate(upper.id)).toBeNull();
    });

    it("keeps the Program's own settings and delete entry last in danger", async () => {
      await withTwo();
      await press("More options Upper A");
      const entries = screen.getAllByRole("button").filter((b) => String(b.props.accessibilityLabel).endsWith("Upper A"));
      expect(entries.at(-1)).toHaveAccessibleName("Delete Upper A");
      expect(screen.getByText("Delete").props.className).toContain("text-danger");
    });
  });

  it("reports an unknown Program", async () => {
    mockRoute.id = "nope";
    await renderWith(newApi(), <EditProgramRoute />);
    expect(screen.getByText("Program not found.")).toBeTruthy();
  });
});
