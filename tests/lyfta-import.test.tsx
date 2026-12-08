import { fireEvent, screen } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { Stack } from "expo-router";
import { readFileSync } from "node:fs";
import path from "node:path";
import HistoryRoute from "../app/history/index";
import ImportRoute from "../app/import";
import SettingsRoute from "../app/settings";
import { AppDataProvider } from "../src/components/AppDataProvider";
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
  await renderRouter({ _layout: Layout, settings: SettingsRoute, import: ImportRoute, "history/index": HistoryRoute }, { initialUrl });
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
