import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { router, Stack } from "expo-router";
import { fireEvent as routerFireEvent, renderRouter, screen as routerScreen } from "expo-router/testing-library";
import BackupRoute from "../app/(tabs)/(train)/backup";
import SettingsRoute from "../app/(tabs)/(train)/settings";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { BackupScreen } from "../src/components/BackupScreen";
import { sessionStoreOf } from "../src/components/session/sessionStore";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { BACKUP_VERSION, parseBackup, serializeBackup } from "../src/domain/backup";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";
import { kg } from "../src/domain/units";

jest.setTimeout(60000);

/**
 * The phone: files by URI, what Android's "save as" and file pickers answer, and what they were asked.
 * `saveTo` null and `open` null are the user backing out of the picker.
 */
const mockPhone = {
  files: new Map<string, string>(),
  saveTo: null as string | null,
  open: null as string | null,
  asked: [] as { action: string; type?: string; title?: string }[],
  writeFails: false,
  /** The disk fills part-way through writing an app file, such as a photo. */
  fills: false,
  /** The next app file is not written before this settles. */
  held: null as Promise<void> | null,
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
  const { PathUtilities } = jest.requireActual("../node_modules/expo-file-system/build/pathUtilities");
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      // A document's URI goes through the real library's joining, which must leave it as the picker gave it.
      this.uri = parts.length === 1 && String(parts[0]).startsWith("content:") ? PathUtilities.join(parts[0]) : join(parts);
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
      const held = mockPhone.held;
      mockPhone.held = null;
      await held;
      mockPhone.files.set(this.uri, mockPhone.fills ? content.slice(0, 3) : content);
      if (mockPhone.fills) throw new Error("no space left");
    }
    delete() {
      if (!mockPhone.files.delete(this.uri)) throw new Error("no such file");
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
// The app's own native module: Android's "save as" answers with the chosen document's URI, or null when backed out.
jest.mock("expo", () => {
  const actual = jest.requireActual("expo");
  const createDocument = {
    createDocument: async (title: string, type: string) => {
      mockPhone.asked.push({ action: "save as", type, title });
      return mockPhone.saveTo;
    },
  };
  return {
    ...actual,
    requireNativeModule: (name: string) => (name === "CreateDocument" ? createDocument : actual.requireNativeModule(name)),
  };
});
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));

/** What the live Session's notification hears of `api` from now on. */
const changesHeard = (api: AppDataApi) => {
  const heard: string[] = [];
  sessionStoreOf(api).observe((change) => heard.push(change));
  return heard;
};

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

const noPhotos = { read: async () => null, write: async () => "", remove: () => {} };

/** A user of kg with one Program, one finished Session of two Set Logs and one unfinished Session of one. */
const setup = () => {
  const api = empty();
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const first = api.startSession();
  const benched = api.addSessionExercise(first.id, "Bench_Press");
  api.recordSetLog(benched.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 2 });
  api.recordSetLog(benched.id, { setType: "working", measure: "reps", amount: 7, loadKg: kg(60), rir: null });
  api.finishSession(first.id);
  const second = api.startSession();
  api.recordSetLog(api.addSessionExercise(second.id, "Bench_Press").id, {
    setType: "warm-up",
    measure: "reps",
    amount: 10,
    loadKg: kg(40),
    rir: null,
  });
  return api;
};

const CHOSEN = "content://drive/document/chosen";

beforeEach(() => {
  mockPhone.files = new Map();
  mockPhone.saveTo = CHOSEN;
  mockPhone.open = CHOSEN;
  mockPhone.asked = [];
  mockPhone.writeFails = false;
  mockPhone.fills = false;
  mockPhone.held = null;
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
    expect(mockPhone.asked).toEqual([{ action: "save as", type: "application/json", title: "trainingtracker-backup-2026-03-02.json" }]);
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

  const PHOTO = "file:///documents/exercise-photos/1-sled.jpg";

  /** `setup`, with a Custom Exercise whose photo is on the phone. */
  const withPhoto = () => {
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
      photoUri: PHOTO,
    });
    mockPhone.files.set(PHOTO, "c3ludGhldGlj");
    return api;
  };
  const sledPhoto = (api: AppDataApi) => api.listExercises().find((e) => e.custom)!.photoUri!;
  const appFiles = () => [...mockPhone.files].filter(([uri]) => uri.startsWith("file:"));

  it("carries a Custom Exercise's photo, and restores it among the app's photos on a new phone", async () => {
    await open(withPhoto());
    await press("Export Backup");

    mockPhone.files.delete(PHOTO);
    const newPhone = empty();
    await open(newPhone);
    await press("Restore a Backup");
    await press("Replace all data");
    expect(sledPhoto(newPhone)).toMatch(/^file:\/\/\/documents\/exercise-photos\/[^/]+\.jpg$/);
    expect(appFiles()).toEqual([[sledPhoto(newPhone), "c3ludGhldGlj"]]);
  });

  it("leaves the photo on the phone, and no other file, when the disk fills during a restore", async () => {
    const api = withPhoto();
    await open(api);
    await press("Export Backup");

    mockPhone.files.set(PHOTO, "bmV3ZXIgcGhvdG8=");
    mockPhone.fills = true;
    await press("Restore a Backup");
    await press("Replace all data");
    expect(message()).toHaveTextContent("Could not restore the Backup: no space left");
    expect(sledPhoto(api)).toBe(PHOTO);
    expect(appFiles()).toEqual([[PHOTO, "bmV3ZXIgcGhvdG8="]]);
  });
});

describe("saving to the document Android's picker names", () => {
  const documents = [
    "content://com.android.providers.downloads.documents/document/msf%3A1000000033",
    "content://com.android.externalstorage.documents/document/primary%3ADownload%2FGym%20log%2Fbackup%20(1).json",
    "content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dencoded%3Dab%2Bcd%3D%3D",
  ];
  /** What each export's file holds of `setup`'s three Set Logs: how many are read back from it. */
  const exports = [
    ["Export Backup", (text: string) => parseBackup(text).tables.setLogs.length],
    ["Export CSV", (text: string) => text.trimEnd().split("\r\n").slice(1).length],
  ] as const;

  it.each(documents.flatMap((uri) => exports.map(([button, setLogsIn]) => [button, uri, setLogsIn] as const)))(
    "%s writes the whole file to %s and nowhere else",
    async (button, uri, setLogsIn) => {
      mockPhone.saveTo = uri;
      // An older, longer file the user chose to replace.
      mockPhone.files.set(uri, "x".repeat(100_000));
      await open(setup());
      await press(button);
      expect([...mockPhone.files.keys()]).toEqual([uri]);
      const text = mockPhone.files.get(uri)!;
      expect(text).not.toContain("xxxx");
      expect(setLogsIn(text)).toBe(3);
    },
  );
});

describe("restore a Backup", () => {
  const savedBackup = async () => {
    const api = setup();
    mockPhone.files.set(CHOSEN, serializeBackup(await api.createBackup(noPhotos)));
  };
  const other = () => {
    const api = empty();
    api.setWeightUnit("lb");
    api.createProgram({ name: "Old plan", goalProfile: "Strength" });
    return api;
  };

  it("asks first, then replaces all data and tells the Session's notification", async () => {
    await savedBackup();
    const api = other();
    const heard = changesHeard(api);
    await open(api);
    await press("Restore a Backup");
    expect(screen.getByTestId("restore-warning")).toHaveTextContent(
      "Replace all data with the Backup made on Mon, 2 Mar 2026? It holds 2 Sessions. Everything now in TrainingTracker is deleted. This cannot be undone.",
    );
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Old plan"]);
    expect(screen.queryByRole("button", { name: "Export Backup" })).toBeNull();
    expect(within(screen.getByTestId("screen-body")).getByRole("button", { name: "Keep my data" })).toBeTruthy();

    await press("Replace all data");
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Upper Lower"]);
    expect(api.getWeightUnit()).toBe("kg");
    expect(api.listSessions()).toHaveLength(1);
    expect(heard).toEqual(["closed"]);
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
    ["a newer Backup", '{"backupVersion": 13}', `This Backup is format version 13, and this app reads up to version ${BACKUP_VERSION}.`],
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
  it("says why it could not be saved", async () => {
    mockPhone.writeFails = true;
    await open(setup());
    await press("Export CSV");
    expect(message()).toHaveTextContent("Could not save the CSV: no space left");
  });

  it("writes nothing and says nothing when the picker is closed", async () => {
    mockPhone.saveTo = null;
    await open(setup());
    await press("Export CSV");
    expect([...mockPhone.files]).toEqual([]);
    expect(screen.queryByTestId("backup-message")).toBeNull();
  });

  it("writes every Set Log, the unfinished Session's too, in the user's unit, marked as UTF-8 for spreadsheets", async () => {
    const api = setup();
    api.setWeightUnit("lb");
    await open(api);
    await press("Export CSV");
    expect(mockPhone.asked).toEqual([{ action: "save as", type: "text/csv", title: "trainingtracker-set-logs-2026-03-02.csv" }]);
    const csv = mockPhone.files.get(CHOSEN)!;
    expect(csv.startsWith("﻿Date,")).toBe(true);
    expect(csv).toContain("Load (lb)");
    const rows = csv.trimEnd().split("\r\n").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe("2026-03-02,2026-03-02 12:00,Freestyle,,Bench Press,1,working,external,,132.28,,,8,,,2,");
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
  /** The route inside the app's navigation, with an empty database. */
  const route = async (initialUrl: "/settings" | "/backup") => {
    const api = empty();
    api.setWeightUnit("kg");
    const Layout = () => (
      <AppDataProvider api={api}>
        <Stack />
      </AppDataProvider>
    );
    await renderRouter({ _layout: Layout, settings: SettingsRoute, backup: BackupRoute }, { initialUrl });
  };

  it.each([
    ["/settings", ["Default rest: 1m 30s", "Backup and export"]],
    ["/backup", ["Restore a Backup", "Export CSV"]],
  ] as const)("puts all of %s's actions in the screen's body", async (url, buttons) => {
    await route(url);
    const body = routerScreen.getByTestId("screen-body");
    for (const name of buttons) expect(within(body).getByRole("button", { name })).toBeTruthy();
  });

  it("opens Backup and export, and Settings shows the restored default rest on return", async () => {
    const source = setup();
    source.setDefaultRestSeconds(135);
    mockPhone.files.set(CHOSEN, serializeBackup(await source.createBackup(noPhotos)));
    const api = empty();
    api.setWeightUnit("kg");
    const Layout = () => (
      <AppDataProvider api={api}>
        <Stack />
      </AppDataProvider>
    );
    await renderRouter({ _layout: Layout, settings: SettingsRoute, backup: BackupRoute }, { initialUrl: "/settings" });
    expect(routerScreen.getByRole("button", { name: "Default rest: 1m 30s" })).toBeTruthy();

    await routerFireEvent.press(routerScreen.getByRole("button", { name: "Backup and export" }));
    expect(routerScreen).toHavePathname("/backup");
    await routerFireEvent.press(routerScreen.getByRole("button", { name: "Restore a Backup" }));
    await act(async () => {});
    await routerFireEvent.press(routerScreen.getByRole("button", { name: "Replace all data" }));
    await act(async () => {});
    await act(async () => router.back());
    expect(routerScreen.getByRole("button", { name: "Default rest: 2m 15s" })).toBeTruthy();
  });

  describe("leaving while a photo is still being restored", () => {
    const CHANGED = "Your data changed while the Backup was being restored, so nothing was replaced. Restore it again to replace it.";

    /** On /backup over /settings, with a restore confirmed whose photo is not written before `finish`. */
    const restoring = async () => {
      const source = setup();
      source.createCustomExercise({
        name: "Sled",
        movementPattern: "carry",
        primaryMuscles: ["quadriceps"],
        secondaryMuscles: [],
        equipment: null,
        requiredEquipment: [],
        loadType: "distance",
        unilateral: false,
        notes: "",
        photoUri: "file:///source/sled.jpg",
      });
      const photos = { ...noPhotos, read: async () => ({ fileName: "sled.jpg", base64: "c3ludGhldGlj" }) };
      mockPhone.files.set(CHOSEN, serializeBackup(await source.createBackup(photos)));

      const api = empty();
      api.setWeightUnit("kg");
      const heard = changesHeard(api);
      const Layout = () => (
        <AppDataProvider api={api}>
          <Stack />
        </AppDataProvider>
      );
      await renderRouter({ _layout: Layout, settings: SettingsRoute, backup: BackupRoute }, { initialUrl: "/settings" });
      let release = () => {};
      mockPhone.held = new Promise<void>((resolve) => (release = resolve));
      await confirm();
      return {
        api,
        heard,
        finish: async () => {
          await act(async () => release());
        },
      };
    };
    const tap = async (name: string) => {
      await routerFireEvent.press(routerScreen.getByRole("button", { name }));
      await act(async () => {});
    };
    const confirm = async () => {
      await tap("Backup and export");
      await tap("Restore a Backup");
      await tap("Replace all data");
    };
    /** What system Back and the header's back arrow both do. */
    const back = () => act(async () => router.back());

    it("keeps what the user changed after going back", async () => {
      const { api, heard, finish } = await restoring();
      await back();
      expect(routerScreen).toHavePathname("/settings");
      await tap("Default rest: 1m 30s");
      await routerFireEvent.press(routerScreen.getByRole("radio", { name: "1m 45s" }));
      await finish();
      expect(api.getDefaultRestSeconds()).toBe(105);
      expect(api.listPrograms()).toEqual([]);
      expect(heard).not.toContain("closed");
    });

    it("keeps the Backup restored after going back and in again", async () => {
      const { api, finish } = await restoring();
      await back();
      const later = empty();
      later.createProgram({ name: "Later", goalProfile: "Strength" });
      mockPhone.files.set(CHOSEN, serializeBackup(await later.createBackup(noPhotos)));
      await confirm();
      expect(routerScreen.getByTestId("backup-message")).toHaveTextContent("Backup restored.");
      await finish();
      expect(api.listPrograms().map((p) => p.name)).toEqual(["Later"]);
    });

    it("says why nothing was replaced when the screen is still there", async () => {
      const { api, finish } = await restoring();
      api.setDefaultRestSeconds(120);
      await finish();
      expect(routerScreen.getByTestId("backup-message")).toHaveTextContent(CHANGED);
    });

    it("restores after going back without changing anything", async () => {
      const { api, finish } = await restoring();
      await back();
      await finish();
      expect(api.listPrograms().map((p) => p.name)).toEqual(["Upper Lower"]);
    });
  });
});
