import { renderRouter } from "expo-router/testing-library";
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import fs from "node:fs";
import path from "node:path";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(120000);

const mockDatabase = { current: undefined as unknown };
const mockMigrations = { current: { success: true } as { success: boolean; error?: Error } };
const mockCapture = jest.fn(async () => "file:///cache/shot.png");
const mockCaptureView = jest.fn(async (_view: unknown) => "file:///cache/view.png");
/** The folder the user picks for the screenshot; rejects when they pick none. */
const mockPickFolder = jest.fn<Promise<unknown>, []>();
/** What is in the folders the user can browse: name to contents. */
const mockSaved = new Map<string, string>();
const mockShare = jest.fn(async (_url: string) => {});
const mockCopied: string[] = [];
const mockOpened: string[] = [];

jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: () => Promise.resolve(), hideAsync: () => Promise.resolve() }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => mockMigrations.current }));
jest.mock("../src/data/client", () => ({ openAppDatabase: () => mockDatabase.current }));
jest.mock("../src/notifications/rest-notification", () => ({
  configureRestNotifications: async () => {},
  cancelRestEnd: async () => {},
  scheduleRestEnd: async () => {},
  alertRestOver: async () => {},
  canAlertOnTime: async () => true,
  requestExactAlarmAccess: async () => {},
}));
jest.mock("react-native-view-shot", () => ({
  captureScreen: () => mockCapture(),
  captureRef: (view: unknown) => mockCaptureView(view),
}));
jest.mock("expo-sharing", () => ({ shareAsync: (url: string) => mockShare(url) }));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "9.8.7", nativeBuildVersion: "42" }));
// /body-weight draws its chart with Skia on a native canvas; the report only needs the screen around it.
jest.mock("@shopify/react-native-skia", () => ({ useFont: () => null }));
jest.mock("victory-native", () => ({ CartesianChart: () => null, Line: () => null, Scatter: () => null }));
jest.mock("expo-file-system", () => ({
  Paths: { document: "file:///documents" },
  Directory: { pickDirectoryAsync: () => mockPickFolder() },
  File: class {
    /** The system file picker hands over the synthetic Lyfta export. */
    static async pickFileAsync() {
      const fixture = jest.requireActual("node:path").join(__dirname, "fixtures", "synthetic-lyfta-export.xlsx");
      const bytes = new Uint8Array(jest.requireActual("node:fs").readFileSync(fixture));
      return { canceled: false, result: { bytes: async () => bytes } };
    }
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join("/");
    }
    async copy(to: { uri: string }) {
      mockCopied.push(`${this.uri} -> ${to.uri}`);
    }
    async bytes() {
      return `bytes of ${this.uri}`;
    }
  },
}));

/** A folder of the phone's shared storage, as the system's folder picker hands one over. */
const mockFolder = (write?: () => Promise<void>) => ({
  createFile: (name: string, mimeType: string) => {
    const file = `${mimeType} Pictures/${name}`;
    mockSaved.set(file, "");
    return {
      write: async (bytes: string) => {
        await write?.();
        mockSaved.set(file, bytes);
      },
      delete: () => void mockSaved.delete(file),
    };
  },
});

const app = path.join(__dirname, "..", "app");
/** Every route file of the app, as the path to open it at. */
const routes = fs
  .readdirSync(app, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx") && file !== "_layout.tsx" && file !== "report-bug.tsx")
  .map(
    (file) =>
      `/${file
        .replace(/\.tsx$/, "")
        .replace(/(^|\/)index$/, "")
        .replace("[id]", "1")}`,
  )
  .sort();

/** Past the Goal Profile and Training Experience steps. */
const chooseGoals = (api: ReturnType<typeof createAppDataApi>) => {
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("intermediate");
};
/** Past the units, Goal Profile and Training Experience steps, at the first Gym Profile. */
const atGymProfile = (api: ReturnType<typeof createAppDataApi>) => {
  api.setWeightUnit("kg");
  chooseGoals(api);
};

beforeEach(() => {
  const database = openTestDatabase();
  const api = createAppDataApi(database, []);
  api.setWeightUnit("kg");
  chooseGoals(api);
  api.createGymProfile({ ...presetSettings("commercial"), name: "Zebra Basement" });
  mockDatabase.current = database;
  mockMigrations.current = { success: true };
  mockCaptureView.mockReset();
  mockCaptureView.mockImplementation(async () => "file:///cache/view.png");
  mockPickFolder.mockReset();
  mockPickFolder.mockImplementation(async () => mockFolder());
  mockSaved.clear();
  mockCapture.mockReset();
  mockCapture.mockImplementation(async () => "file:///cache/shot.png");
  mockShare.mockReset();
  mockShare.mockImplementation(async () => {});
  mockCopied.length = 0;
  mockOpened.length = 0;
  const { Linking } = jest.requireActual("react-native");
  jest.spyOn(Linking, "openURL").mockImplementation(async (url) => {
    mockOpened.push(url as string);
  });
});

/** Lets the capture, the navigation and the sheet settle under the router's fake timers. */
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(500);
  });

async function openReport(from = "/exercises") {
  const router = await renderRouter(app, { initialUrl: from });
  await settle();
  // Screens under the focused one stay mounted, each with its own header.
  await fireEvent.press(screen.getAllByRole("button", { name: "More options" }).at(-1)!);
  await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
  await settle();
  return router;
}

const preview = () => screen.getByTestId("issue-preview");
const openedBody = () => new URL(mockOpened[0]).searchParams.get("body");
const submit = async () => {
  await fireEvent.press(screen.getByRole("button", { name: "Open GitHub issue" }));
  await settle();
};
const describeBug = (text: string) => fireEvent.changeText(screen.getByLabelText("What went wrong?"), text);

describe("Report a bug", () => {
  it("finds every route of the app", () => {
    expect(routes).toEqual(expect.arrayContaining(["/", "/exercises", "/history", "/programs", "/settings", "/sessions/start"]));
    expect(routes.length).toBeGreaterThanOrEqual(18);
  });

  it.each(routes)("is reachable from the header menu of %s", async (route) => {
    const router = await openReport(route);
    expect(router.getPathname()).toBe("/report-bug");
    expect(screen.getByLabelText("What went wrong?")).toBeTruthy();
  });

  it("captures the screen before opening the report, and names the route it came from with ids replaced", async () => {
    let capturedAt = "";
    let router: Awaited<ReturnType<typeof renderRouter>> | undefined;
    mockCapture.mockImplementation(async () => {
      capturedAt = router!.getPathname();
      return "file:///cache/shot.png";
    });
    router = await renderRouter(app, { initialUrl: "/exercises/Barbell_Squat" });
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
    await settle();
    expect(capturedAt).toBe("/exercises/Barbell_Squat");
    expect(preview()).toHaveTextContent(/Route: \/exercises\/<id>/);
    expect(preview()).not.toHaveTextContent(/Barbell_Squat/);
    expect(screen.getByLabelText("Screenshot of the screen being reported")).toBeTruthy();
  });

  it("previews the app state without anything personal", async () => {
    await openReport();
    expect(preview()).toHaveTextContent(/App version: 9\.8\.7 \(build 42\)/);
    expect(preview()).toHaveTextContent(/gym_profiles: 1/);
    expect(preview()).toHaveTextContent(/Route: \/exercises Session in progress: no/);
    expect(preview()).not.toHaveTextContent(/Zebra/);
  });

  it("writes every state of the report screen in the style guide's pairs and type", async () => {
    // Opened directly, so that no other screen is behind it.
    await renderRouter(app, { initialUrl: "/report-bug" });
    await settle();
    expect(textProblems()).toEqual([]);
    await submit();
    expect(screen.getByText("Say what went wrong.")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("lists errors that reached the global handler, redacted", async () => {
    const utils = (globalThis as unknown as { ErrorUtils: { getGlobalHandler(): (error: unknown, fatal?: boolean) => void } }).ErrorUtils;
    await renderRouter(app, { initialUrl: "/exercises" });
    await settle();
    // The error still reaches the handler that was there before: under Jest, one that throws it on.
    await act(async () => {
      expect(() => utils.getGlobalHandler()(new RangeError("no room for 137.5 in Zebra Basement"), false)).toThrow("no room");
    });
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
    await settle();
    expect(preview()).toHaveTextContent(/RangeError: message withheld/);
    expect(preview()).not.toHaveTextContent(/no room|137|Zebra/);
  });

  it("requires a description", async () => {
    await openReport();
    await describeBug("   ");
    await submit();
    expect(screen.getByText("Say what went wrong.")).toBeTruthy();
    expect(mockOpened).toEqual([]);
    expect(mockShare).not.toHaveBeenCalled();
    await describeBug("The timer stops");
    expect(screen.queryByText("Say what went wrong.")).toBeNull();
  });

  it("saves the screenshot where the user can browse to it, then opens the issue showing exactly the previewed text", async () => {
    const order: string[] = [];
    mockShare.mockImplementation(async (url) => void order.push(`share ${url}, ${mockSaved.size} saved, ${mockOpened.length} opened`));
    await openReport();
    await describeBug("The timer stops");
    await fireEvent.changeText(screen.getByLabelText("What did you expect? (optional)"), "It keeps running");
    await submit();
    expect([...mockSaved]).toEqual([
      [expect.stringMatching(/^image\/png Pictures\/trainingtracker-bug-report-\d+\.png$/), "bytes of file:///cache/shot.png"],
    ]);
    expect(order).toEqual(["share file:///documents/trainingtracker-bug-report.png, 1 saved, 0 opened"]);
    expect(mockOpened).toHaveLength(1);
    expect(mockOpened[0]).toContain("https://github.com/XScythe/trainingtracker/issues/new?");
    expect(new URL(mockOpened[0]).searchParams.get("title")).toBe("The timer stops");
    expect(new URL(mockOpened[0]).searchParams.has("labels")).toBe(false);
    expect(preview()).toHaveTextContent(openedBody()!, { normalizer: (text) => text });
    expect(openedBody()).toContain("## Expected\n\nIt keeps running");
    expect(openedBody()).toContain("## Screenshot");
    expect(openedBody()).toContain("## App state");
    expect(openedBody()).toContain("<!-- trainingtracker:bug-report -->");
  });

  const NOT_SAVED = "The screenshot was not saved. Choose a folder for it, or turn it off to open the issue without it.";

  it.each([
    ["the user picks no folder", () => Promise.reject(new Error("cancelled"))],
    [
      "the folder takes no new file",
      async () => ({
        createFile: () => {
          throw new Error("read only");
        },
      }),
    ],
    ["the file cannot be written", async () => mockFolder(() => Promise.reject(new Error("no space")))],
  ])("stays, leaving nothing behind, when %s", async (_, pick) => {
    mockPickFolder.mockImplementation(pick);
    await openReport();
    await describeBug("The timer stops");
    await submit();
    expect(screen.getByText(NOT_SAVED)).toBeTruthy();
    expect([...mockSaved]).toEqual([]);
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockOpened).toEqual([]);
    mockPickFolder.mockImplementation(async () => mockFolder());
    await submit();
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
    expect(mockSaved.size).toBe(1);
    expect(mockOpened).toHaveLength(1);
  });

  it.each([
    ["is dismissed", async () => {}],
    ["cannot be shown", () => Promise.reject(new Error("no share sheet"))],
  ])("has the screenshot saved and opens the issue when the share sheet %s", async (_, share) => {
    mockShare.mockImplementation(share);
    await openReport();
    await describeBug("The timer stops");
    await submit();
    expect(mockSaved.size).toBe(1);
    expect(mockOpened).toHaveLength(1);
  });

  it("leaves the screenshot and the app state out of the preview and the body when toggled off", async () => {
    await openReport();
    await describeBug("The timer stops");
    expect(preview()).toHaveTextContent(/## Screenshot/);
    expect(preview()).toHaveTextContent(/## App state/);
    await fireEvent.press(screen.getByRole("checkbox", { name: "Include screenshot" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Include app state" }));
    expect(preview()).not.toHaveTextContent(/## Screenshot/);
    expect(preview()).not.toHaveTextContent(/## App state|Schema migration/);
    expect(screen.queryByLabelText("Screenshot of the screen being reported")).toBeNull();
    await submit();
    expect(openedBody()).toBe("## Description\n\nThe timer stops\n\n<!-- trainingtracker:bug-report -->");
    expect(mockPickFolder).not.toHaveBeenCalled();
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockCopied).toEqual([]);
  });

  it("works without a screenshot when the screen cannot be captured", async () => {
    mockCapture.mockImplementation(async () => {
      throw new Error("no surface");
    });
    await openReport();
    expect(screen.getByText("No screenshot could be taken.")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Include screenshot" })).toBeDisabled();
    expect(preview()).not.toHaveTextContent(/## Screenshot/);
  });

  it("says so when the browser cannot be opened", async () => {
    const { Linking } = jest.requireActual("react-native");
    jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("no browser"));
    await openReport();
    await describeBug("The timer stops");
    await submit();
    expect(screen.getByText("Could not open the browser.")).toBeTruthy();
  });

  it("closes the header menu without reporting", async () => {
    await renderRouter(app, { initialUrl: "/exercises" });
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    await fireEvent.press(screen.getByRole("button", { name: "Close menu" }));
    expect(screen.queryByRole("button", { name: "Report a bug" })).toBeNull();
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

describe("Report a bug where there is no navigation header", () => {
  const freshDatabase = (setUp: (api: ReturnType<typeof createAppDataApi>) => void) => {
    const database = openTestDatabase();
    setUp(createAppDataApi(database, []));
    mockDatabase.current = database;
  };
  const press = async (name: string) => {
    await fireEvent.press(screen.getByRole("button", { name }));
    await settle();
  };
  const reportFromHere = async () => {
    await fireEvent.press(within(screen.getByTestId("reportable-view")).getByRole("button", { name: "More options" }));
    await press("Report a bug");
  };

  /** Each visible state outside the navigator: how to reach it, what it shows, and how the report names it. */
  const states = {
    "the units step": {
      reach: async () => {
        freshDatabase(() => {});
        await renderRouter(app, { initialUrl: "/" });
        await settle();
        await fireEvent.press(screen.getByRole("radio", { name: "lb" }));
      },
      shows: () => expect(screen.getByRole("radio", { name: "lb" })).toBeChecked(),
      route: "/first-run/units",
    },
    "the Goal Profile step": {
      reach: async () => {
        freshDatabase((api) => api.setWeightUnit("kg"));
        await renderRouter(app, { initialUrl: "/" });
        await settle();
        await fireEvent.press(screen.getByRole("radio", { name: "Fat Loss" }));
      },
      shows: () => expect(screen.getByRole("radio", { name: "Fat Loss", checked: true })).toBeTruthy(),
      route: "/first-run/goal-profile",
    },
    "the Training Experience step": {
      reach: async () => {
        freshDatabase((api) => {
          api.setWeightUnit("kg");
          api.setGoalProfile("Strength");
        });
        await renderRouter(app, { initialUrl: "/" });
        await settle();
        await fireEvent.press(screen.getByRole("radio", { name: "Advanced" }));
      },
      shows: () => expect(screen.getByRole("radio", { name: "Advanced", checked: true })).toBeTruthy(),
      route: "/first-run/training-experience",
    },
    "the Gym Profile presets": {
      reach: async () => {
        freshDatabase(atGymProfile);
        await renderRouter(app, { initialUrl: "/" });
        await settle();
      },
      shows: () => expect(screen.getByText("Set up your first Gym Profile")).toBeTruthy(),
      route: "/first-run/gym-profile-presets",
    },
    "the first Gym Profile's editor": {
      reach: async () => {
        freshDatabase(atGymProfile);
        await renderRouter(app, { initialUrl: "/" });
        await settle();
        await press("Commercial gym");
        await fireEvent.changeText(screen.getByLabelText("Name"), "Half typed");
      },
      shows: () => expect(screen.getByLabelText("Name").props.value).toBe("Half typed"),
      route: "/first-run/gym-profile",
    },
    "the Starter Program step": {
      reach: async () => {
        freshDatabase(atGymProfile);
        await renderRouter(app, { initialUrl: "/" });
        await settle();
        await press("Commercial gym");
        await press("Save and continue");
        await press("Skip");
        await press("Training days per week: 3");
        await fireEvent.press(screen.getByRole("radio", { name: "4 days per week" }));
      },
      shows: () => expect(screen.getByRole("button", { name: "Training days per week: 4" })).toBeTruthy(),
      route: "/first-run/starter-program",
    },
    "the demo over a live Session": {
      reach: async () => {
        const api = createAppDataApi(mockDatabase.current as ReturnType<typeof openTestDatabase>);
        const session = api.startSession();
        api.addSessionExercise(session.id, "Barbell_Squat");
        await renderRouter(app, { initialUrl: `/sessions/${session.id}` });
        await settle();
        await press("Demo Barbell Squat");
      },
      shows: () => expect(screen.getByRole("button", { name: "Close demo Barbell Squat" })).toBeTruthy(),
      route: "/sessions/<id>/demo",
    },
    "the review of an import's names": {
      reach: async () => {
        await renderRouter(app, { initialUrl: "/import" });
        await settle();
        await press("Choose Lyfta export");
        await press("Review exercise names");
      },
      shows: () => expect(screen.getByRole("header", { name: "Imaginary Sled Contraption" })).toBeTruthy(),
      route: "/import/review",
    },
    "the review's library search": {
      reach: async () => {
        await renderRouter(app, { initialUrl: "/import" });
        await settle();
        await press("Choose Lyfta export");
        await press("Review exercise names");
        await press("Search library Imaginary Sled Contraption");
        await fireEvent.changeText(screen.getByLabelText("Search exercises"), "half typed");
      },
      shows: () => expect(screen.getByLabelText("Search exercises").props.value).toBe("half typed"),
      route: "/import/search",
    },
    "the review's new Custom Exercise form": {
      reach: async () => {
        await renderRouter(app, { initialUrl: "/import" });
        await settle();
        await press("Choose Lyfta export");
        await press("Review exercise names");
        await press("Create Custom Exercise Imaginary Sled Contraption");
        await fireEvent.changeText(screen.getByLabelText("Name"), "Half typed");
      },
      shows: () => expect(screen.getByLabelText("Name").props.value).toBe("Half typed"),
      route: "/import/new-exercise",
    },
    "the review's Custom Exercise form that refused to submit": {
      reach: async () => {
        await renderRouter(app, { initialUrl: "/import" });
        await settle();
        await press("Choose Lyfta export");
        await press("Review exercise names");
        await press("Create Custom Exercise Imaginary Sled Contraption");
        await press("Create Custom Exercise");
      },
      shows: () => expect(screen.getByText("Needs a primary muscle.")).toBeTruthy(),
      route: "/import/new-exercise",
    },
    "the search for another Exercise of an Exercise Mapping": {
      reach: async () => {
        const api = createAppDataApi(mockDatabase.current as ReturnType<typeof openTestDatabase>);
        api.rememberExerciseMapping("lyfta", "Imaginary Sled Contraption", "Barbell_Squat");
        await renderRouter(app, { initialUrl: "/exercise-mappings" });
        await settle();
        await press("Change Imaginary Sled Contraption");
      },
      shows: () => expect(screen.getByRole("header", { name: "Exercise for Imaginary Sled Contraption" })).toBeTruthy(),
      route: "/exercise-mappings/search",
    },
    "a database that would not update": {
      reach: async () => {
        mockMigrations.current = { success: false, error: new Error("no such column: Zebra") };
        // Nothing can be read from it either.
        mockDatabase.current = {};
        await renderRouter(app, { initialUrl: "/" });
        await settle();
      },
      shows: () => expect(screen.getByText(/Could not update the database/)).toBeTruthy(),
      route: "/database-update-failed",
    },
  };

  describe.each(Object.entries(states))("on %s", (_, state) => {
    it("reports that state, with a screenshot of it, and returns to it unchanged", async () => {
      await state.reach();
      state.shows();
      // The state's own menu: a navigation header under a sheet cannot be reached.
      const view = screen.getByTestId("reportable-view");
      await fireEvent.press(within(view).getByRole("button", { name: "More options" }));
      await press("Report a bug");

      // A capture of the view itself, since a capture of the screen misses what a sheet draws over it.
      expect(mockCaptureView).toHaveBeenCalledTimes(1);
      expect(mockCapture).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Screenshot of the screen being reported").props.source).toEqual({ uri: "file:///cache/view.png" });
      expect(preview()).toHaveTextContent(new RegExp(`Route: ${state.route} `));
      expect(preview()).not.toHaveTextContent(/Zebra/);
      // The report's own bar; the state behind it is not all restyled yet.
      expect(textProblems().filter((problem) => /^"(Report a bug|Close)":/.test(problem))).toEqual([]);

      await describeBug("It stops");
      await submit();
      expect(mockSaved.size).toBe(1);
      expect(openedBody()).toContain(`Route: ${state.route}\n`);

      await press("Close report");
      expect(screen.queryByLabelText("What went wrong?")).toBeNull();
      state.shows();
    });
  });

  it("says what it cannot read of a database that would not update", async () => {
    await states["a database that would not update"].reach();
    await reportFromHere();
    expect(preview()).toHaveTextContent(/Schema migration: unknown/);
    expect(preview()).toHaveTextContent(/Rows per table: unknown/);
  });

  it("still reports when the view cannot be captured", async () => {
    mockCaptureView.mockImplementation(async () => {
      throw new Error("no surface");
    });
    await states["the Gym Profile presets"].reach();
    await reportFromHere();
    expect(screen.getByText("No screenshot could be taken.")).toBeTruthy();
  });

  it("has the header menu on an address no screen answers", async () => {
    await openReport("/nowhere/at-all");
    expect(screen.getByLabelText("What went wrong?")).toBeTruthy();
    expect(preview()).not.toHaveTextContent(/nowhere|at-all/);
  });

  // A new step before the navigator needs the action, and its place in this walk from a first launch.
  it("offers reporting at each step of onboarding, returns to it as it was left, and offers it on the screen after", async () => {
    freshDatabase(() => {});
    await renderRouter(app, { initialUrl: "/" });
    await settle();
    const walk = [
      { step: "the units step", fill: () => fireEvent.press(screen.getByRole("radio", { name: "lb" })), next: "Continue" },
      { step: "the Goal Profile step", fill: () => fireEvent.press(screen.getByRole("radio", { name: "Fat Loss" })), next: "Continue" },
      {
        step: "the Training Experience step",
        fill: () => fireEvent.press(screen.getByRole("radio", { name: "Advanced" })),
        next: "Continue",
      },
      { step: "the Gym Profile presets", fill: async () => {}, next: "Commercial gym" },
      {
        step: "the first Gym Profile's editor",
        fill: () => fireEvent.changeText(screen.getByLabelText("Name"), "Half typed"),
        next: "Save and continue",
      },
    ] as const;
    for (const { step, fill, next } of walk) {
      await fill();
      states[step].shows();
      await reportFromHere();
      expect(preview()).toHaveTextContent(new RegExp(`Route: ${states[step].route} `));
      await press("Close report");
      states[step].shows();
      await press(next);
    }
    // The optional first Weigh-in has no report action yet.
    await press("Skip");
    const starter = states["the Starter Program step"];
    await press("Training days per week: 3");
    await fireEvent.press(screen.getByRole("radio", { name: "4 days per week" }));
    await reportFromHere();
    expect(preview()).toHaveTextContent(new RegExp(`Route: ${starter.route} `));
    await press("Close report");
    starter.shows();
    await press("Skip");
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    await press("Report a bug");
    expect(preview()).toHaveTextContent(/Route: \/ /);
  });

  // A new full-screen sheet needs the action and a state above.
  it("knows every file that draws over the navigator", () => {
    const root = path.join(__dirname, "..");
    const sources = ["app", "src/components"].flatMap((dir) =>
      fs
        .readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".tsx"))
        .map((file) => `${dir}/${file}`),
    );
    const using = (pattern: RegExp) => sources.filter((file) => pattern.test(fs.readFileSync(path.join(root, file), "utf8"))).sort();
    expect(using(/<Modal\b/)).toEqual(
      [
        // The header menu itself.
        "src/components/ui/HeaderMenu.tsx",
        // A choice's bottom sheet: not full screen, and one tap or back returns to the screen, which has the action.
        "src/components/ui/BottomSheet.tsx",
        // The sheets of an import's review and of an Exercise Mapping, which hold a ReportableView.
        "src/components/ImportReview.tsx",
        "src/components/ExerciseMappingsScreen.tsx",
        // The report, over what it reports.
        "src/components/ReportableView.tsx",
        // The demo sheet, which holds a ReportableView.
        "src/components/SessionHelpers.tsx",
      ].sort(),
    );
    expect(using(/<ReportableView\b/)).toEqual([
      "app/_layout.tsx",
      "src/components/ExerciseMappingsScreen.tsx",
      "src/components/GoalProfileGate.tsx",
      "src/components/GymProfileGate.tsx",
      "src/components/ImportReview.tsx",
      "src/components/SessionHelpers.tsx",
      "src/components/StarterProgramStep.tsx",
      "src/components/UnitsGate.tsx",
    ]);
    // What wraps the navigator in the root layout can replace it.
    const wrappers = [...fs.readFileSync(path.join(root, "app/_layout.tsx"), "utf8").matchAll(/<(\w+Gate)\b/g)].map((match) => match[1]);
    expect(wrappers).toEqual(["UnitsGate", "GoalProfileGate", "GymProfileGate"]);
  });
});
