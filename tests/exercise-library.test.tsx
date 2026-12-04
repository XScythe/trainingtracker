import { fireEvent, render, screen } from "@testing-library/react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseDetailScreen } from "../src/components/ExerciseDetailScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { createAppDataApi, type Exercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return { Link: ({ children }: { children: unknown }) => <Pressable>{children as never}</Pressable> };
});

const squat: Exercise = {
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
const curl: Exercise = {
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
const bar: Exercise = {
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
const api = createAppDataApi(openTestDatabase(), [squat, curl, bar], { squat: [1, 2] });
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
    await fireEvent.press(screen.getByLabelText("Equipment barbell"));
    expect(screen.queryByText("Dumbbell Curl")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Equipment barbell"));
    await fireEvent.press(screen.getByLabelText("Muscle biceps"));
    expect(screen.queryByText("Barbell Squat")).toBeNull();
  });
});

describe("ExerciseDetailScreen", () => {
  it("shows muscles, equipment and instructions", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
    expect(screen.getByText("quadriceps")).toBeTruthy();
    expect(screen.getByText("glutes")).toBeTruthy();
    expect(screen.getByText("barbell")).toBeTruthy();
    expect(screen.getByText("2. Sit down.")).toBeTruthy();
    expect(screen.getByLabelText("Exercise demonstration")).toBeTruthy();
  });

  it("shows Movement Pattern and cues", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getByText("squat")).toBeTruthy();
    expect(screen.getByText("• Brace hard")).toBeTruthy();
  });

  it("shows Not listed when Equipment is missing", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="pullup" />);
    expect(screen.getByText("Not listed")).toBeTruthy();
    expect(screen.queryByText("None")).toBeNull();
  });
});
