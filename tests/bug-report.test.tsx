// test-inputs: app src/components tests/fixtures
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
/** The phone's gallery: whether this Android lets the app add to it, and what adding does. */
const mockCanSave = jest.fn(() => true);
const mockSavePicture = jest.fn(async (_uri: string, _fileName: string) => {});
/** The folder the user picks for the screenshot where the gallery takes none; rejects when they pick none. */
const mockPickFolder = jest.fn<Promise<unknown>, []>();
/** What is in the folders the user can browse: name to contents. */
const mockSaved = new Map<string, string>();
const mockOpened: string[] = [];

jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: () => Promise.resolve(), hideAsync: () => Promise.resolve() }));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => mockMigrations.current }));
jest.mock("../src/data/client", () => ({ openAppDatabase: () => mockDatabase.current }));
jest.mock("react-native-view-shot", () => ({
  captureScreen: () => mockCapture(),
  captureRef: (view: unknown) => mockCaptureView(view),
}));
jest.mock("expo", () => {
  const actual = jest.requireActual("expo");
  const gallery = { canSave: () => mockCanSave(), save: (uri: string, fileName: string) => mockSavePicture(uri, fileName) };
  return {
    ...actual,
    requireOptionalNativeModule: (name: string) => (name === "SavePicture" ? gallery : actual.requireOptionalNativeModule(name)),
  };
});
jest.mock("expo-application", () => ({ nativeApplicationVersion: "9.8.7", nativeBuildVersion: "42" }));
// /body-weight draws its chart with Skia on a native canvas; the report only needs the screen around it.
jest.mock("@shopify/react-native-skia", () => ({ useFont: () => null }));
jest.mock("victory-native", () => ({ CartesianChart: () => null, Line: () => null, Scatter: () => null }));
jest.mock("expo-file-system", () => ({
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
  mockCanSave.mockReturnValue(true);
  mockSavePicture.mockReset();
  mockSavePicture.mockImplementation(async () => {});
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

/** Opens what the report keeps folded. */
const unfold = () => fireEvent.press(screen.getByRole("button", { name: "What will be sent" }));

/** The same, as far as the press on Report a bug. */
const reportSlowly = async () => {
  await fireEvent.press(screen.getByRole("button", { name: "More options" }));
  await settle();
  await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
};

/** Reports from the header menu, which only the live Session and an unknown address have. */
const reportFromMenu = async () => {
  await fireEvent.press(screen.getByRole("button", { name: "More options" }));
  await settle();
  await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
  await settle();
  await unfold();
};

/** Reports from the row in Settings. */
async function openReport() {
  const router = await renderRouter(app, { initialUrl: "/settings" });
  await settle();
  await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
  await settle();
  await unfold();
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
  it("captures the screen before opening the report, and names the route it came from with ids replaced", async () => {
    let capturedAt = "";
    mockCapture.mockImplementation(async () => {
      capturedAt = router.getPathname();
      return "file:///cache/shot.png";
    });
    const { id } = createAppDataApi(mockDatabase.current as ReturnType<typeof openTestDatabase>).startSession();
    const router = await renderRouter(app, { initialUrl: `/sessions/${id}` });
    await settle();
    await reportFromMenu();
    expect(capturedAt).toBe(`/sessions/${id}`);
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(preview()).toHaveTextContent(/Route: \/sessions\/<id>/);
    expect(preview()).not.toHaveTextContent(id);
    expect(screen.getByLabelText("Screenshot of the screen being reported")).toBeTruthy();
  });

  it("captures the screen before the header menu opens over it, once", async () => {
    await renderRouter(app, { initialUrl: "/nowhere/at-all" });
    await settle();
    let menuWasOpen = true;
    mockCapture.mockImplementation(async () => {
      menuWasOpen = screen.queryByRole("button", { name: "Report a bug" }) !== null;
      return "file:///cache/shot.png";
    });
    await reportFromMenu();
    expect(menuWasOpen).toBe(false);
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("report-screenshot").props.source).toEqual({ uri: "file:///cache/shot.png" });
  });

  it("does not hold the menu up for a capture that never ends", async () => {
    await renderRouter(app, { initialUrl: "/nowhere/at-all" });
    await settle();
    mockCapture.mockImplementation(() => new Promise(() => {}));
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("button", { name: "Report a bug" })).toBeNull();
    await settle();
    expect(screen.getByRole("button", { name: "Report a bug" })).toBeTruthy();
  });

  it("waits for a slow capture, and never reports an earlier screen in its place", async () => {
    await renderRouter(app, { initialUrl: "/nowhere/at-all" });
    await settle();
    mockCapture.mockImplementation(() => new Promise((done) => setTimeout(() => done("file:///cache/slow.png"), 1200)));
    await reportSlowly();
    expect(screen.queryByLabelText("What went wrong?")).toBeNull();
    await settle();
    await settle();
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("report-screenshot").props.source).toEqual({ uri: "file:///cache/slow.png" });
  });

  it("is, from Settings, about the screen Settings was opened from", async () => {
    let capturedAt = "";
    const router = await renderRouter(app, { initialUrl: "/" });
    await settle();
    mockCapture.mockImplementation(async () => {
      capturedAt = router.getPathname();
      return "file:///cache/train.png";
    });
    await fireEvent.press(screen.getByRole("button", { name: "Settings" }));
    await settle();
    expect(router.getPathname()).toBe("/settings");
    await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
    await settle();
    await unfold();
    expect(capturedAt).toBe("/");
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(preview()).toHaveTextContent(/Route: \/ /);
  });

  it("shows the screenshot whole", async () => {
    await openReport();
    expect(screen.queryByLabelText("The whole screenshot")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Screenshot of the screen being reported"));
    expect(screen.getByLabelText("The whole screenshot").props.source).toEqual({ uri: "file:///cache/shot.png" });
  });

  it("asks for one thing, and keeps what will be sent folded", async () => {
    await renderRouter(app, { initialUrl: "/settings" });
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
    await settle();
    expect(screen.getByLabelText("What went wrong?").props.autoFocus).toBe(true);
    expect(screen.getByText("Issues are public: send nothing private.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "What will be sent" })).toBeCollapsed();
    expect(screen.queryByTestId("issue-preview")).toBeNull();
    await unfold();
    expect(preview()).toHaveTextContent(/## App state/);
  });

  it("previews the app state without anything personal", async () => {
    await openReport();
    expect(preview()).toHaveTextContent(/App version: 9\.8\.7 \(build 42\)/);
    expect(preview()).toHaveTextContent(/gym_profiles: 1/);
    expect(preview()).toHaveTextContent(/Route: \/settings Session in progress: no/);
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
    await renderRouter(app, { initialUrl: "/settings" });
    await settle();
    // The error still reaches the handler that was there before: under Jest, one that throws it on.
    await act(async () => {
      expect(() => utils.getGlobalHandler()(new RangeError("no room for 137.5 in Zebra Basement"), false)).toThrow("no room");
    });
    await fireEvent.press(screen.getByRole("button", { name: "Report a bug" }));
    await settle();
    await unfold();
    expect(preview()).toHaveTextContent(/RangeError: message withheld/);
    expect(preview()).not.toHaveTextContent(/no room|137|Zebra/);
  });

  it("requires a description", async () => {
    await openReport();
    await describeBug("   ");
    await submit();
    expect(screen.getByText("Say what went wrong.")).toBeTruthy();
    expect(mockOpened).toEqual([]);
    expect(mockSavePicture).not.toHaveBeenCalled();
    await describeBug("The timer stops");
    expect(screen.queryByText("Say what went wrong.")).toBeNull();
  });

  it("saves the screenshot to the gallery, then opens the issue showing exactly the previewed text", async () => {
    mockSavePicture.mockImplementation(async () => expect(mockOpened).toEqual([]));
    await openReport();
    await describeBug("The timer stops");
    await submit();
    expect(mockSavePicture.mock.calls).toEqual([
      ["file:///cache/shot.png", expect.stringMatching(/^trainingtracker-bug-report-\d+\.png$/)],
    ]);
    expect(mockPickFolder).not.toHaveBeenCalled();
    expect(mockOpened).toHaveLength(1);
    expect(mockOpened[0]).toContain("https://github.com/XScythe/trainingtracker/issues/new?");
    expect(new URL(mockOpened[0]).searchParams.get("title")).toBe("The timer stops");
    expect(new URL(mockOpened[0]).searchParams.has("labels")).toBe(false);
    expect(preview()).toHaveTextContent(openedBody()!, { normalizer: (text) => text });
    expect(openedBody()).toContain("## Screenshot");
    expect(openedBody()).toContain("## App state");
    expect(openedBody()).toContain("<!-- trainingtracker:bug-report -->");

    // Back from the browser and sent again: the gallery already has the picture.
    await submit();
    expect(mockSavePicture).toHaveBeenCalledTimes(1);
    expect(mockOpened).toHaveLength(2);
  });

  const NOT_SAVED = "The screenshot was not saved. Try again, or leave it out.";

  it("stays when the gallery takes no picture, and sends without it once it is left out", async () => {
    mockSavePicture.mockRejectedValue(new Error("no space"));
    await openReport();
    await describeBug("The timer stops");
    await submit();
    expect(screen.getByText(NOT_SAVED)).toBeTruthy();
    expect(mockOpened).toEqual([]);
    await fireEvent.press(screen.getByRole("button", { name: "Leave out the screenshot" }));
    await submit();
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
    expect(openedBody()).not.toContain("## Screenshot");
  });

  describe("before Android 10, where the gallery takes a permission", () => {
    beforeEach(() => mockCanSave.mockReturnValue(false));

    it("saves the screenshot into the folder the user picks", async () => {
      await openReport();
      await describeBug("The timer stops");
      await submit();
      expect(mockSavePicture).not.toHaveBeenCalled();
      expect([...mockSaved]).toEqual([
        [expect.stringMatching(/^image\/png Pictures\/trainingtracker-bug-report-\d+\.png$/), "bytes of file:///cache/shot.png"],
      ]);
      expect(mockOpened).toHaveLength(1);
    });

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
      expect(mockOpened).toEqual([]);
      mockPickFolder.mockImplementation(async () => mockFolder());
      await submit();
      expect(screen.queryByText(NOT_SAVED)).toBeNull();
      expect(mockSaved.size).toBe(1);
      expect(mockOpened).toHaveLength(1);
    });
  });

  it("leaves the screenshot and the app state out of the preview and the body, and takes the screenshot back", async () => {
    await openReport();
    await describeBug("The timer stops");
    expect(preview()).toHaveTextContent(/## Screenshot/);
    expect(preview()).toHaveTextContent(/## App state/);
    const leaveOut = () => fireEvent.press(screen.getByRole("button", { name: "Leave out the screenshot" }));
    await leaveOut();
    expect(preview()).not.toHaveTextContent(/## Screenshot/);
    await fireEvent.press(screen.getByRole("button", { name: "Attach the screenshot" }));
    expect(preview()).toHaveTextContent(/## Screenshot/);
    await leaveOut();
    await fireEvent.press(screen.getByRole("switch", { name: "Include app state" }));
    expect(preview()).not.toHaveTextContent(/## App state|Schema migration/);
    expect(screen.queryByLabelText("Screenshot of the screen being reported")).toBeNull();
    await submit();
    expect(openedBody()).toBe("## Description\n\nThe timer stops\n\n<!-- trainingtracker:bug-report -->");
    expect(mockSavePicture).not.toHaveBeenCalled();
    expect(mockPickFolder).not.toHaveBeenCalled();
  });

  it("works without a screenshot when the screen cannot be captured", async () => {
    mockCapture.mockImplementation(async () => {
      throw new Error("no surface");
    });
    await openReport();
    expect(screen.getByText("No screenshot could be taken.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /screenshot/ })).toBeNull();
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
    await renderRouter(app, { initialUrl: "/nowhere/at-all" });
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Close menu" }));
    expect(screen.queryByRole("button", { name: "Report a bug" })).toBeNull();
    expect(screen.queryByLabelText("What went wrong?")).toBeNull();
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
    await settle();
    await press("Report a bug");
    await unfold();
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
        await press("More options");
        await press("How to Barbell Squat");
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
      await settle();
      await press("Report a bug");
      await unfold();

      // A capture of the view itself, since a capture of the screen misses what a sheet draws over it.
      expect(mockCaptureView).toHaveBeenCalledTimes(1);
      expect(mockCapture).not.toHaveBeenCalled();
      expect(screen.getByTestId("report-screenshot").props.source).toEqual({ uri: "file:///cache/view.png" });
      expect(preview()).toHaveTextContent(new RegExp(`Route: ${state.route} `));
      expect(preview()).not.toHaveTextContent(/Zebra/);
      // The report's own bar; the state behind it is not all restyled yet.
      expect(textProblems().filter((problem) => /^"(Report a bug|Close)":/.test(problem))).toEqual([]);

      await describeBug("It stops");
      await submit();
      expect(mockSavePicture).toHaveBeenCalledTimes(1);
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
    await renderRouter(app, { initialUrl: "/nowhere/at-all" });
    await settle();
    await reportFromMenu();
    expect(screen.getByLabelText("What went wrong?")).toBeTruthy();
    expect(preview()).not.toHaveTextContent(/nowhere|at-all/);
  });

  // A new step before the navigator needs the action, and its place in this walk from a first launch.
  it("offers reporting at each step of onboarding, returns to it as it was left, and offers it in Settings after", async () => {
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
    await press("Settings");
    await press("Report a bug");
    await unfold();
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
        "src/components/DemoSheet.tsx",
        // A demo's photo full screen: one tap or back returns to the screen or sheet, which has the action.
        "src/components/DemoFullScreen.tsx",
      ].sort(),
    );
    expect(using(/<ReportableView\b/)).toEqual([
      "app/_layout.tsx",
      "src/components/DemoSheet.tsx",
      "src/components/ExerciseMappingsScreen.tsx",
      "src/components/GoalProfileGate.tsx",
      "src/components/GymProfileGate.tsx",
      "src/components/ImportReview.tsx",
      "src/components/StarterProgramStep.tsx",
      "src/components/UnitsGate.tsx",
    ]);
    // What wraps the navigator in the root layout can replace it.
    const wrappers = [...fs.readFileSync(path.join(root, "app/_layout.tsx"), "utf8").matchAll(/<(\w+Gate)\b/g)].map((match) => match[1]);
    expect(wrappers).toEqual(["UnitsGate", "GoalProfileGate", "GymProfileGate"]);
  });
});
