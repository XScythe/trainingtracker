import { fireEvent, screen } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { Stack } from "expo-router";
import { readFileSync } from "node:fs";
import path from "node:path";
import ExerciseMappingsRoute from "../app/exercise-mappings";
import HistoryRoute from "../app/history/index";
import ImportRoute from "../app/import";
import SettingsRoute from "../app/settings";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { lyftaDuration, lyftaSession, lyftaWorkbook, serialIn2024 } from "../src/domain/fixtures/synthetic-lyfta";
import { createTestAppDataApi } from "../src/data/testing";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));

/** The system file picker: what the user picks next, null for backing out of it. */
const mockPicked = { current: null as Uint8Array | null };
jest.mock("expo-file-system", () => ({
  File: {
    pickFileAsync: async () => {
      const bytes = mockPicked.current;
      return bytes === null ? { canceled: true, result: null } : { canceled: false, result: { bytes: async () => bytes } };
    },
  },
}));

const fixture = new Uint8Array(readFileSync(path.join(__dirname, "fixtures", "synthetic-lyfta-export.xlsx")));

const open = async (api = createTestAppDataApi(), initialUrl = "/import") => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  const routes = {
    _layout: Layout,
    settings: SettingsRoute,
    import: ImportRoute,
    "exercise-mappings": ExerciseMappingsRoute,
    "history/index": HistoryRoute,
  };
  await renderRouter(routes, { initialUrl });
  return api;
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const importFile = async (bytes: Uint8Array | null) => {
  mockPicked.current = bytes;
  await press("Choose Lyfta export");
};

describe("importing from Lyfta", () => {
  it("is reached from Settings", async () => {
    await open(createTestAppDataApi(), "/settings");
    await press("Import from Lyfta");
    expect(await screen.findByRole("button", { name: "Choose Lyfta export" })).toBeTruthy();
  });

  it("imports the picked file and summarises what happened", async () => {
    await open();
    await importFile(fixture);

    expect(await screen.findByLabelText("Imported 2")).toBeTruthy();
    expect(screen.getByLabelText("Skipped as duplicates 0")).toBeTruthy();
    expect(screen.getByLabelText("Waiting for review 1")).toBeTruthy();
    expect(screen.getByText(/an exercise name the app does not know yet/)).toBeTruthy();
    expect(screen.getByText("Warnings (3)")).toBeTruthy();
    expect(screen.getAllByTestId("import-warning")[0]).toHaveTextContent("Barbell Squat: 1 set had no weight and was imported as 0 kg.");
    expect(textProblems()).toEqual([]);
  });

  it("leads to the imported Sessions in history", async () => {
    await open();
    await importFile(fixture);
    await press("View history");

    expect(await screen.findByRole("button", { name: /^Open Upper Day / })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Open Legs and Cardio / })).toBeTruthy();
  });

  it("says a Session already imported was skipped", async () => {
    await open();
    await importFile(fixture);
    await importFile(fixture);

    expect(await screen.findByLabelText("Skipped as duplicates 2")).toBeTruthy();
    expect(screen.getByLabelText("Imported 0")).toBeTruthy();
    expect(screen.getByText("No warnings.")).toBeTruthy();
  });

  it("says why a file cannot be imported, and drops the last summary", async () => {
    const api = await open();
    await importFile(fixture);
    await importFile(new TextEncoder().encode("not a workbook"));

    expect(await screen.findByRole("alert")).toHaveTextContent("This is not an xlsx file.");
    expect(screen.queryByTestId("import-summary")).toBeNull();
    expect(api.listSessions()).toHaveLength(2);
    expect(textProblems()).toEqual([]);
  });

  it("does nothing when the user backs out of the picker", async () => {
    const api = await open();
    await importFile(null);

    expect(screen.queryByTestId("import-summary")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.listSessions()).toEqual([]);
  });
});

/** One Session naming two Exercises the library only nearly has. */
const nearNames = lyftaWorkbook(
  lyftaSession("Arms", serialIn2024(5, 3, 9), lyftaDuration(0, 30, 0), [
    { Exercise: "Hammer Curl", Weight: 12, Reps: 10 },
    { Exercise: "Bench Press (Barbell)", Weight: 60, Reps: 5 },
  ]),
);

const idOf = (api: ReturnType<typeof createTestAppDataApi>, name: string) => api.listExercises().find((e) => e.name === name)!.id;
const sets = (api: ReturnType<typeof createTestAppDataApi>) =>
  api.listSessions().flatMap((s) => s.exercises.map((e) => `${e.exerciseName} ${e.setLogs.length}`));

const review = async (bytes: Uint8Array) => {
  const api = await open();
  await importFile(bytes);
  await press("Review exercise names");
  return api;
};
const choose = (exercise: string, name: string) => fireEvent.press(screen.getByRole("radio", { name: `${exercise} for ${name}` }));

describe("reviewing the names an import did not know", () => {
  it("suggests Exercises with their confidence, and imports the waiting Sessions once each name is confirmed", async () => {
    const api = await review(nearNames);

    expect(screen.getByRole("header", { name: "Hammer Curl" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Hammer Curls for Hammer Curl" })).toHaveTextContent(/99% match/);
    // However sure, nothing is chosen for the user.
    expect(screen.queryAllByRole("radio", { checked: true })).toEqual([]);
    expect(screen.getByRole("button", { name: "Save and import" })).toBeDisabled();
    expect(textProblems()).toEqual([]);

    await choose("Hammer Curls", "Hammer Curl");
    await choose("Barbell Bench Press - Medium Grip", "Bench Press (Barbell)");
    expect(screen.getByRole("radio", { name: "Hammer Curls for Hammer Curl" })).toBeChecked();
    expect(api.listSessions()).toEqual([]);
    await press("Save and import");

    expect(await screen.findByLabelText("Imported 1")).toBeTruthy();
    expect(screen.getByLabelText("Waiting for review 0")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review exercise names" })).toBeNull();
    expect(sets(api)).toEqual(["Hammer Curls 1", "Barbell Bench Press - Medium Grip 1"]);
    expect(api.listExerciseMappings().map((m) => m.name)).toEqual(["Bench Press (Barbell)", "Hammer Curl"]);
  });

  it("keeps the names still to be reviewed when only some are confirmed", async () => {
    await review(nearNames);
    await choose("Hammer Curls", "Hammer Curl");
    await press("Save and import");

    expect(screen.queryByRole("header", { name: "Hammer Curl" })).toBeNull();
    expect(screen.getByRole("header", { name: "Bench Press (Barbell)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save and import" })).toBeDisabled();

    await press("Close");
    expect(screen.getByLabelText("Imported 0")).toBeTruthy();
    expect(screen.getByLabelText("Waiting for review 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Review exercise names" })).toBeTruthy();
  });

  it("maps a name with no suggestion to an Exercise found in the library", async () => {
    const api = await review(fixture);
    expect(screen.getByText("No similar Exercise found.")).toBeTruthy();

    await press("Search library Imaginary Sled Contraption");
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "barbell squat");
    await press("Barbell Squat");
    expect(screen.getByRole("radio", { name: "Barbell Squat for Imaginary Sled Contraption" })).toBeChecked();
    await press("Save and import");

    expect(await screen.findByLabelText("Imported 3")).toBeTruthy();
    expect(api.listSessions().map((s) => s.title)).toContain("Odd Machines");
  });

  it("creates a Custom Exercise from a name", async () => {
    const api = await review(fixture);

    await press("Create Custom Exercise Imaginary Sled Contraption");
    expect(screen.getByDisplayValue("Imaginary Sled Contraption")).toBeTruthy();
    await fireEvent.press(screen.getByRole("checkbox", { name: "Primary muscles quadriceps" }));
    await press("Create Custom Exercise");

    expect(screen.getByRole("radio", { name: "Imaginary Sled Contraption for Imaginary Sled Contraption" })).toBeChecked();
    await press("Save and import");

    expect(await screen.findByLabelText("Imported 3")).toBeTruthy();
    expect(api.listExercises({ search: "Imaginary Sled" })).toMatchObject([{ custom: true, primaryMuscles: ["quadriceps"] }]);
    expect(sets(api)).toContain("Imaginary Sled Contraption 1");
  });

  it("can leave the library search and the Custom Exercise form without choosing", async () => {
    const api = await review(fixture);
    await press("Search library Imaginary Sled Contraption");
    await press("Cancel");
    await press("Create Custom Exercise Imaginary Sled Contraption");
    await press("Cancel");

    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(api.listExercises({ search: "Imaginary Sled" })).toEqual([]);
  });
});

describe("Exercise Mappings in Settings", () => {
  it("says there are none yet", async () => {
    await open(createTestAppDataApi(), "/settings");
    await press("Exercise Mappings");
    expect(await screen.findByText("No Exercise Mappings yet")).toBeTruthy();
  });

  it("shows what each name means and changes it", async () => {
    const api = createTestAppDataApi();
    api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", idOf(api, "Barbell Squat"));
    await open(api, "/exercise-mappings");

    expect(textProblems()).toEqual([]);
    const row = screen.getByRole("button", { name: "Change Imaginary Sled Contraption" });
    expect(row).toHaveTextContent(/Imaginary Sled Contraption.*Lyfta · Barbell Squat/);
    await fireEvent.press(row);
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "leg press");
    await press("Leg Press");

    expect(screen.getByRole("button", { name: "Change Imaginary Sled Contraption" })).toHaveTextContent(/Lyfta · Leg Press/);
    expect(api.listExerciseMappings()).toMatchObject([{ exerciseName: "Leg Press" }]);
  });
});
