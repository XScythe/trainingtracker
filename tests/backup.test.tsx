import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router, Stack } from "expo-router";
import { fireEvent as routerFireEvent, renderRouter, screen as routerScreen } from "expo-router/testing-library";
import BackupRoute from "../app/backup";
import SettingsRoute from "../app/settings";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { BackupScreen } from "../src/components/BackupScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { parseBackup, serializeBackup } from "../src/domain/backup";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);

/**
 * The phone: files by URI, what Android's "save as" and file pickers answer, and what they were asked.
 * `saveTo` null and `open` null are the user backing out of the picker.
 */
const mockPhone = {
  files: new Map<string, string>(),
  saveTo: null as string | null,
  open: null as string | null,
  asked: [] as { action: string; type?: string | undefined; title?: unknown }[],
  writeFails: false,
};

jest.mock("expo-file-system", () => {
  const join = (parts: unknown[]) => parts.map((p) => (typeof p === "string" ? p : (p as { uri: string }).uri)).join("/");
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get name() {
      return this.uri.split("/").at(-1)!;
    }
    get exists() {
      return mockPhone.files.has(this.uri);
    }
    async text() {
      const content = mockPhone.files.get(this.uri);
      if (content === undefined) throw new Error("no such file");
      return content;
    }
    async base64() {
      return this.text();
    }
    async write(content: string) {
      mockPhone.files.set(this.uri, content);
    }
    open(mode: string) {
      if (mockPhone.writeFails) throw new Error("no space left");
      if (mode !== "wt") throw new Error(`a chosen file is overwritten whole, not opened ${mode}`);
      mockPhone.files.set(this.uri, "");
      return {
        writeBytes: async (bytes: Uint8Array) => {
          mockPhone.files.set(this.uri, new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes));
        },
        close: () => {},
      };
    }
    static async pickFileAsync() {
      mockPhone.asked.push({ action: "open" });
      return mockPhone.open === null ? { canceled: true, result: null } : { canceled: false, result: new File(mockPhone.open) };
    }
  }
  return { File, Directory, Paths: { document: "file:///documents" }, FileMode: { Truncate: "wt" } };
});
jest.mock("expo-intent-launcher", () => ({
  ResultCode: { Success: -1, Canceled: 0 },
  startActivityAsync: async (action: string, params: { type?: string; extra?: Record<string, unknown> }) => {
    mockPhone.asked.push({ action, type: params.type, title: params.extra?.["android.intent.extra.TITLE"] });
    return mockPhone.saveTo === null ? { resultCode: 0 } : { resultCode: -1, data: mockPhone.saveTo };
  },
}));
const mockCancelRestEnd = jest.fn(async () => undefined);
jest.mock("../src/notifications/rest-notification", () => ({ cancelRestEnd: () => mockCancelRestEnd() }));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));

const bench: BundledExercise = {
  id: "Bench_Press",
  name: "Bench Press",
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

const empty = () => createAppDataApi(openTestDatabase(), [bench]);

/** A user of kg with one Program, one finished Session of two Set Logs and one unfinished Session of one. */
const setup = () => {
  const api = empty();
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const first = api.startSession();
  const benched = api.addSessionExercise(first.id, "Bench_Press");
  api.recordSetLog(benched.id, { setType: "working", amount: 8, loadKg: 60, rir: 2 });
  api.recordSetLog(benched.id, { setType: "working", amount: 7, loadKg: 60, rir: null });
  api.finishSession(first.id);
  const second = api.startSession();
  api.recordSetLog(api.addSessionExercise(second.id, "Bench_Press").id, { setType: "warm-up", amount: 10, loadKg: 40, rir: null });
  return api;
};

const CHOSEN = "content://drive/document/chosen";

beforeEach(() => {
  mockPhone.files = new Map();
  mockPhone.saveTo = CHOSEN;
  mockPhone.open = CHOSEN;
  mockPhone.asked = [];
  mockPhone.writeFails = false;
  mockCancelRestEnd.mockClear();
  jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 2, 2, 12).getTime());
});
afterEach(() => jest.restoreAllMocks());

const open = (api: AppDataApi) =>
  render(
    <AppDataProvider api={api}>
      <BackupScreen />
    </AppDataProvider>,
  );
const press = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await act(async () => {});
};
const message = () => screen.getByTestId("backup-message");

describe("export a Backup", () => {
  it("asks Android where to save it and writes every record there", async () => {
    const api = setup();
    await open(api);
    await press("Export Backup");
    expect(mockPhone.asked).toEqual([
      { action: "android.intent.action.CREATE_DOCUMENT", type: "application/json", title: "trainingtracker-backup-2026-03-02.json" },
    ]);
    const saved = parseBackup(mockPhone.files.get(CHOSEN)!);
    expect(saved.tables.setLogs).toHaveLength(3);
    expect(saved.tables.programs).toMatchObject([{ name: "Upper Lower" }]);
    expect(message()).toHaveTextContent("Backup saved.");
  });

  it("writes nothing and says nothing when the picker is closed", async () => {
    mockPhone.saveTo = null;
    await open(setup());
    await press("Export Backup");
    expect([...mockPhone.files]).toEqual([]);
    expect(screen.queryByTestId("backup-message")).toBeNull();
  });

  it("says why it could not be saved", async () => {
    mockPhone.writeFails = true;
    await open(setup());
    await press("Export Backup");
    expect(message()).toHaveTextContent("Could not save the Backup: no space left");
  });

  it("carries a Custom Exercise's photo, and restores it among the app's photos on a new phone", async () => {
    const photoUri = "file:///documents/exercise-photos/1-sled.jpg";
    const api = setup();
    api.createCustomExercise({
      name: "Sled",
      movementPattern: "carry",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: null,
      requiredEquipment: [],
      loadType: "distance",
      unilateral: false,
      notes: "",
      photoUri,
    });
    mockPhone.files.set(photoUri, "c3ludGhldGlj");
    await open(api);
    await press("Export Backup");

    mockPhone.files.delete(photoUri);
    const newPhone = empty();
    await open(newPhone);
    await press("Restore a Backup");
    await press("Replace all data");
    expect(mockPhone.files.get(photoUri)).toBe("c3ludGhldGlj");
    expect(newPhone.listExercises().find((e) => e.custom)?.photoUri).toBe(photoUri);
  });
});

describe("restore a Backup", () => {
  const savedBackup = async () => {
    const api = setup();
    mockPhone.files.set(CHOSEN, serializeBackup(await api.createBackup({ read: async () => null, write: async () => "" })));
  };
  const other = () => {
    const api = empty();
    api.setWeightUnit("lb");
    api.createProgram({ name: "Old plan", goalProfile: "Strength" });
    return api;
  };

  it("asks first, then replaces all data and stops the Rest Timer's notification", async () => {
    await savedBackup();
    const api = other();
    await open(api);
    await press("Restore a Backup");
    expect(screen.getByTestId("restore-warning")).toHaveTextContent(
      "Replace all data with the Backup made on Mon, 2 Mar 2026? It holds 2 Sessions. Everything now in TrainingTracker is deleted. This cannot be undone.",
    );
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Old plan"]);
    expect(screen.queryByRole("button", { name: "Export Backup" })).toBeNull();

    await press("Replace all data");
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Upper Lower"]);
    expect(api.getWeightUnit()).toBe("kg");
    expect(api.listSessions()).toHaveLength(1);
    expect(mockCancelRestEnd).toHaveBeenCalled();
    expect(message()).toHaveTextContent("Backup restored.");
    expect(screen.queryByTestId("restore-warning")).toBeNull();
  });

  it("keeps the data when declined", async () => {
    await savedBackup();
    const api = other();
    await open(api);
    await press("Restore a Backup");
    await press("Keep my data");
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Old plan"]);
    expect(screen.queryByTestId("restore-warning")).toBeNull();
    expect(screen.getByRole("button", { name: "Export Backup" })).toBeTruthy();
  });

  it("does nothing when no file is picked", async () => {
    mockPhone.open = null;
    const api = other();
    await open(api);
    await press("Restore a Backup");
    expect(screen.queryByTestId("restore-warning")).toBeNull();
    expect(screen.queryByTestId("backup-message")).toBeNull();
  });

  it.each([
    ["a newer Backup", '{"backupVersion": 9}', "This Backup is format version 9, and this app reads up to version 1."],
    ["a file that is not a Backup", "Date,Set", "This file is not a TrainingTracker Backup."],
  ])("refuses %s with the reason, before asking anything", async (_what, content, reason) => {
    mockPhone.files.set(CHOSEN, content);
    const api = other();
    await open(api);
    await press("Restore a Backup");
    expect(message()).toHaveTextContent(reason, { exact: false });
    expect(screen.queryByTestId("restore-warning")).toBeNull();
    expect(api.listPrograms()).toHaveLength(1);
  });

  it("says why a file could not be read", async () => {
    mockPhone.open = "content://drive/document/gone";
    await open(other());
    await press("Restore a Backup");
    expect(message()).toHaveTextContent("Could not read the file: no such file");
  });
});

describe("export CSV", () => {
  it("writes every Set Log, the unfinished Session's too, in the user's unit, marked as UTF-8 for spreadsheets", async () => {
    const api = setup();
    api.setWeightUnit("lb");
    await open(api);
    await press("Export CSV");
    expect(mockPhone.asked).toEqual([
      { action: "android.intent.action.CREATE_DOCUMENT", type: "text/csv", title: "trainingtracker-set-logs-2026-03-02.csv" },
    ]);
    const csv = mockPhone.files.get(CHOSEN)!;
    expect(csv.startsWith("﻿Date,")).toBe(true);
    expect(csv).toContain("Load (lb)");
    const rows = csv.trimEnd().split("\r\n").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe("2026-03-02,12:00,Freestyle,,Bench Press,1,working,external,,132.28,,,8,,,2");
    expect(rows[2]).toContain("warm-up");
    expect(message()).toHaveTextContent("CSV saved.");
  });
});

describe("the Backup screen's look", () => {
  it("writes everything in an allowed color pair, a family and a size, in each of its states", async () => {
    await open(setup());
    expect(textProblems()).toEqual([]);
    await press("Export Backup");
    expect(textProblems()).toEqual([]);
    await press("Restore a Backup");
    expect(textProblems()).toEqual([]);
    await press("Keep my data");
    mockPhone.files.set(CHOSEN, "nonsense");
    await press("Restore a Backup");
    expect(textProblems()).toEqual([]);
  });
});

describe("from Settings", () => {
  it("opens Backup and export, and Settings shows the restored default rest on return", async () => {
    const source = setup();
    source.setDefaultRestSeconds(135);
    mockPhone.files.set(CHOSEN, serializeBackup(await source.createBackup({ read: async () => null, write: async () => "" })));
    const api = empty();
    api.setWeightUnit("kg");
    const Layout = () => (
      <AppDataProvider api={api}>
        <Stack />
      </AppDataProvider>
    );
    await renderRouter({ _layout: Layout, settings: SettingsRoute, backup: BackupRoute }, { initialUrl: "/settings" });
    expect(routerScreen.getByTestId("default-rest")).toHaveTextContent("Default rest 1:30");

    await routerFireEvent.press(routerScreen.getByRole("button", { name: "Backup and export" }));
    expect(routerScreen).toHavePathname("/backup");
    await routerFireEvent.press(routerScreen.getByRole("button", { name: "Restore a Backup" }));
    await act(async () => {});
    await routerFireEvent.press(routerScreen.getByRole("button", { name: "Replace all data" }));
    await act(async () => {});
    await act(async () => router.back());
    expect(routerScreen.getByTestId("default-rest")).toHaveTextContent("Default rest 2:15");
  });
});
