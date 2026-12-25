// test-inputs: tests/fixtures
import { fireEvent, screen, within } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { Stack } from "expo-router";
import { readFileSync } from "node:fs";
import path from "node:path";
import ExerciseMappingsRoute from "../app/(tabs)/(train)/exercise-mappings";
import TrainRoute from "../app/(tabs)/(train)/index";
import ImportRoute from "../app/(tabs)/(train)/import";
import SettingsRoute from "../app/(tabs)/(train)/settings";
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

jest.mock("../src/components/exercisePhoto", () => ({ pickExercisePhoto: async () => "file:///documents/exercise-photos/sled.jpg" }));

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
    index: TrainRoute,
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

  it("leads to the imported Sessions on Train", async () => {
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

const chooseMuscle = async () => {
  await press("Primary muscles: None");
  await fireEvent.press(screen.getByRole("checkbox", { name: "Primary muscles quadriceps" }));
  await press("Done");
};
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
    await chooseMuscle();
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

const UNKNOWN = "Imaginary Sled Contraption";

/** Creates a Custom Exercise from the review's button for a name, as the form stands but for its one missing muscle. */
const createFromReview = async (name: string) => {
  await press(`Create Custom Exercise ${name}`);
  await chooseMuscle();
  await press("Create Custom Exercise");
};

/** The two ways out of the review's list. Android's Back reaches the sheet as its close request. */
const exits = {
  Close: () => press("Close"),
  "Android Back": () => fireEvent(screen.container.queryAll((node) => node.type === "Modal")[0], "requestClose"),
};
const leave = async (exit: keyof typeof exits) => {
  await exits[exit]();
  expect(screen.queryByRole("header", { name: "Review exercise names" })).toBeNull();
};
const checked = () => screen.queryAllByRole("radio", { checked: true }).map((radio) => radio.props.accessibilityLabel);

describe.each<keyof typeof exits>(["Close", "Android Back"])("leaving the review by %s after creating a Custom Exercise", (exit) => {
  it("keeps the only unknown name answered, ready to import", async () => {
    const api = await review(fixture);
    await createFromReview(UNKNOWN);
    await leave(exit);
    await press("Review exercise names");

    expect(checked()).toEqual([`${UNKNOWN} for ${UNKNOWN}`]);
    await press("Save and import");
    expect(await screen.findByLabelText("Imported 3")).toBeTruthy();
    expect(api.listExercises({ search: "Imaginary Sled" })).toHaveLength(1);
  });

  it("keeps it answered among other unknown names, which stay unanswered", async () => {
    await review(nearNames);
    await createFromReview("Hammer Curl");
    await leave(exit);
    await press("Review exercise names");

    expect(checked()).toEqual(["Hammer Curl for Hammer Curl"]);
    expect(screen.getByRole("button", { name: "Save and import" })).toBeEnabled();
  });

  it("keeps every name created before leaving, even one then answered differently", async () => {
    const api = await review(nearNames);
    await createFromReview("Hammer Curl");
    await createFromReview("Bench Press (Barbell)");
    // Not saved, so leaving drops this choice and the created Exercise stands.
    await choose("Hammer Curls", "Hammer Curl");
    await leave(exit);
    await press("Review exercise names");

    expect(checked()).toEqual(["Bench Press (Barbell) for Bench Press (Barbell)", "Hammer Curl for Hammer Curl"]);
    await press("Save and import");
    expect(await screen.findByLabelText("Imported 1")).toBeTruthy();
    expect(sets(api)).toEqual(["Hammer Curl 1", "Bench Press (Barbell) 1"]);
  });

  it("keeps a name created after some were already saved", async () => {
    await review(nearNames);
    await choose("Hammer Curls", "Hammer Curl");
    await press("Save and import");
    await createFromReview("Bench Press (Barbell)");
    await leave(exit);
    await press("Review exercise names");

    expect(checked()).toEqual(["Bench Press (Barbell) for Bench Press (Barbell)"]);
  });

  it("does not answer a name with a choice that was never saved", async () => {
    await review(nearNames);
    await choose("Hammer Curls", "Hammer Curl");
    await leave(exit);
    await press("Review exercise names");

    expect(checked()).toEqual([]);
    expect(screen.getByRole("button", { name: "Save and import" })).toBeDisabled();
  });
});

describe("the review's Custom Exercise form", () => {
  it("is drawn by the style guide, with its submit as the footer's primary action", async () => {
    await review(fixture);
    await press(`Create Custom Exercise ${UNKNOWN}`);

    expect(screen.getByRole("header", { name: "New Custom Exercise" })).toBeTruthy();
    // Within the sheet: the Import screen under it has its own body and footer.
    const sheet = within(screen.getByTestId("reportable-view"));
    const footer = within(sheet.getByTestId("screen-footer"));
    expect(footer.getByRole("button", { name: "Create Custom Exercise" })).toBeTruthy();
    expect(footer.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(sheet.getAllByTestId("screen-body")).toHaveLength(1);
    expect(textProblems()).toEqual([]);

    // One of several is a radio, any of several a checkbox, and on or off a switch.
    for (const [field, value] of [
      ["Movement pattern", "isolation"],
      ["Equipment", "none"],
      ["Load type", "External weight"],
    ]) {
      await fireEvent.press(screen.getByRole("button", { name: new RegExp(`^${field}: `) }));
      const radio = screen.getByRole("radio", { name: `${field} ${value}` });
      expect(radio).toBeChecked();
      expect(textProblems()).toEqual([]);
      // Choosing closes the sheet.
      await fireEvent.press(radio);
      expect(screen.queryByRole("radio")).toBeNull();
    }
    for (const [field, value] of [
      ["Primary muscles", "quadriceps"],
      ["Secondary muscles", "quadriceps"],
      ["Equipment needed", "machine"],
    ]) {
      await press(`${field}: None`);
      expect(screen.getByRole("checkbox", { name: `${field} ${value}` })).not.toBeChecked();
      expect(textProblems()).toEqual([]);
      await press("Done");
    }
    await fireEvent.press(screen.getByRole("switch", { name: "Unilateral" }));
    expect(screen.getByRole("switch", { name: "Unilateral" })).toBeChecked();
  });

  it("says in the footer what is missing", async () => {
    await review(fixture);
    await press(`Create Custom Exercise ${UNKNOWN}`);
    await fireEvent.changeText(screen.getByLabelText("Name"), "");
    await press("Create Custom Exercise");

    const footer = within(within(screen.getByTestId("reportable-view")).getByTestId("screen-footer"));
    expect(footer.getByText(/^Needs a name and a primary muscle/)).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("adds, changes and removes a photo with Buttons drawn by the style guide", async () => {
    await review(fixture);
    await press(`Create Custom Exercise ${UNKNOWN}`);
    await press("Add photo");

    expect(await screen.findByLabelText("Exercise photo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change photo" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Remove photo");
    expect(screen.queryByLabelText("Exercise photo")).toBeNull();
    expect(screen.getByRole("button", { name: "Add photo" })).toBeTruthy();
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
