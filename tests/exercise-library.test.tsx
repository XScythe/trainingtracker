import { fireEvent, render, screen } from "@testing-library/react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseDetailScreen } from "../src/components/ExerciseDetailScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { presetSettings } from "../src/domain/gym-profile";
import { openTestDatabase } from "../src/data/testing";

const mockNavigate = jest.fn();

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children, href }: { children: React.ReactElement; href: unknown }) => (
      <Pressable onPress={() => mockNavigate(href)}>{children}</Pressable>
    ),
    useFocusEffect: () => undefined,
    useRouter: () => ({ push: mockNavigate }),
    // The system hides its header: the app's own draws what stands at its end.
    Stack: {
      Screen: ({ options }: { options: { headerRight?: (props: object) => React.ReactNode } }) => options.headerRight?.({}) ?? null,
    },
  };
});

const squat: BundledExercise = {
  id: "squat",
  name: "Barbell Squat",
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: ["glutes"],
  instructions: ["Stand tall.", "Sit down."],
  movementPattern: "squat",
  equipmentCategories: ["barbell"],
  loadType: "external",
  unilateral: false,
  cues: ["Brace hard"],
};
const curl: BundledExercise = {
  id: "curl",
  name: "Dumbbell Curl",
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["biceps"],
  secondaryMuscles: [],
  instructions: ["Curl."],
  movementPattern: "isolation",
  equipmentCategories: ["barbell"],
  loadType: "external",
  unilateral: false,
  cues: ["Control it"],
};
const bar: BundledExercise = {
  id: "pullup",
  name: "Scapular Pull-Up",
  equipment: null,
  level: null,
  category: "strength",
  primaryMuscles: ["lats"],
  secondaryMuscles: [],
  instructions: ["Hang from a bar."],
  movementPattern: "vertical pull",
  equipmentCategories: ["barbell"],
  loadType: "external",
  unilateral: false,
  cues: ["Shoulders down"],
};
const hackSquat: BundledExercise = { ...squat, id: "hack", name: "Hack Squat", equipment: "machine", equipmentCategories: ["machine"] };
const legPress: BundledExercise = {
  ...squat,
  id: "press",
  name: "Leg Press",
  equipment: "machine",
  equipmentCategories: ["machine"],
  movementPattern: "hinge",
};
const kettlebellSquat: BundledExercise = {
  ...squat,
  id: "kb",
  name: "Kettlebell Squat",
  equipment: "kettlebells",
  equipmentCategories: ["kettlebell"],
};
const db = openTestDatabase();
const api = createAppDataApi(db, [squat, curl, bar, hackSquat, legPress, kettlebellSquat], { squat: [1, 2] });
const wrap = (ui: React.ReactElement) => render(<AppDataProvider api={api}>{ui}</AppDataProvider>);

jest.setTimeout(60000);

describe("ExerciseLibraryScreen", () => {
  it("lists, searches and filters Exercises", async () => {
    await wrap(<ExerciseLibraryScreen />);
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
    expect(screen.getByText("Dumbbell Curl")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "curl");
    expect(screen.queryByText("Barbell Squat")).toBeNull();
    expect(screen.getByText("Dumbbell Curl")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "");
    await fireEvent.press(screen.getByRole("button", { name: "Filters" }));
    await fireEvent.press(screen.getByLabelText("Equipment barbell"));
    expect(screen.queryByText("Dumbbell Curl")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Equipment barbell"));
    await fireEvent.press(screen.getByRole("button", { name: /^Show \d+ Exercises$/ }));
    await fireEvent.press(screen.getByLabelText("Muscle biceps"));
    expect(screen.queryByText("Barbell Squat")).toBeNull();
  });
});

describe("ExerciseDetailScreen", () => {
  it("shows the demo, tags and cues, and the instructions once asked for", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
    for (const tag of ["Primary muscle quadriceps", "Secondary muscle glutes", "Equipment barbell", "Movement pattern squat"])
      expect(screen.getByLabelText(tag)).toBeTruthy();
    expect(screen.getByTestId("exercise-demo")).toBeTruthy();
    // The cues are in sight, the instructions a press away.
    expect(screen.getByText("Brace hard")).toBeTruthy();
    expect(screen.queryByText("Sit down.")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "How to, step by step" }));
    const steps = screen.getAllByTestId("instruction-step");
    expect(steps).toHaveLength(2);
    expect(steps[1]).toHaveTextContent("2Sit down.", { exact: true });
    await fireEvent.press(screen.getByRole("button", { name: "How to, step by step" }));
    expect(screen.queryByTestId("instruction-step")).toBeNull();
  });

  it("shows Same Pattern and Same Muscles Alternatives the active Gym Profile supports, and opens one", async () => {
    api.createGymProfile({ ...presetSettings("blank"), equipment: ["barbell", "machine"] });
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getByText("Same Pattern")).toBeTruthy();
    expect(screen.getByText("Same Muscles")).toBeTruthy();
    expect(screen.getAllByLabelText("Alternative Hack Squat").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Alternative Leg Press").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Alternative Kettlebell Squat")).toBeNull();
    expect(screen.queryByLabelText("Alternative Barbell Squat")).toBeNull();
    await fireEvent.press(screen.getAllByLabelText("Alternative Hack Squat")[0]);
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/exercises/[id]", params: { id: "hack" } });
  });

  it("shows Not listed when Equipment is missing", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="pullup" />);
    expect(screen.getByLabelText("Equipment not listed")).toBeTruthy();
    expect(screen.queryByText("None")).toBeNull();
  });
});
