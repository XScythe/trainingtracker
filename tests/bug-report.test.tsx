import { renderRouter } from "expo-router/testing-library";
import { act, fireEvent, screen } from "@testing-library/react-native";
import fs from "node:fs";
import path from "node:path";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(120000);

const mockDatabase = { current: undefined as unknown };
const mockCapture = jest.fn(async () => "file:///cache/shot.png");
const mockShare = jest.fn(async (_url: string) => {});
const mockCopied: string[] = [];
const mockOpened: string[] = [];

jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: () => Promise.resolve(), hideAsync: () => Promise.resolve() }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => ({ success: true }) }));
jest.mock("../src/data/client", () => ({ openAppDatabase: () => mockDatabase.current }));
jest.mock("../src/notifications/rest-notification", () => ({
  configureRestNotifications: async () => {},
  cancelRestEnd: async () => {},
  scheduleRestEnd: async () => {},
  alertRestOver: async () => {},
  canAlertOnTime: async () => true,
  requestExactAlarmAccess: async () => {},
}));
jest.mock("react-native-view-shot", () => ({ captureScreen: () => mockCapture() }));
jest.mock("expo-sharing", () => ({ shareAsync: (url: string) => mockShare(url) }));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "9.8.7", nativeBuildVersion: "42" }));
jest.mock("expo-file-system", () => ({
  Paths: { document: "file:///documents" },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join("/");
    }
    async copy(to: { uri: string }) {
      mockCopied.push(`${this.uri} -> ${to.uri}`);
    }
  },
}));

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

beforeEach(() => {
  const database = openTestDatabase();
  const api = createAppDataApi(database, []);
  api.setWeightUnit("kg");
  api.createGymProfile({ ...presetSettings("commercial"), name: "Zebra Basement" });
  mockDatabase.current = database;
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
    expect(preview()).toHaveTextContent(/RangeError: no room for <n> in <text>/);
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

  it("saves and shares the screenshot, then opens the issue showing exactly the previewed text", async () => {
    const order: string[] = [];
    mockShare.mockImplementation(async (url) => void order.push(`share ${url}, ${mockOpened.length} opened`));
    await openReport();
    await describeBug("The timer stops");
    await fireEvent.changeText(screen.getByLabelText("What did you expect? (optional)"), "It keeps running");
    await submit();
    expect(mockCopied).toEqual(["file:///cache/shot.png -> file:///documents/trainingtracker-bug-report.png"]);
    expect(order).toEqual(["share file:///documents/trainingtracker-bug-report.png, 0 opened"]);
    expect(mockOpened).toHaveLength(1);
    expect(mockOpened[0]).toContain("https://github.com/XScythe/trainingtracker/issues/new?");
    expect(new URL(mockOpened[0]).searchParams.get("title")).toBe("The timer stops");
    expect(new URL(mockOpened[0]).searchParams.get("labels")).toBe("bug,needs-triage");
    expect(preview()).toHaveTextContent(openedBody()!, { normalizer: (text) => text });
    expect(openedBody()).toContain("## Expected\n\nIt keeps running");
    expect(openedBody()).toContain("## Screenshot");
    expect(openedBody()).toContain("## App state");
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
    expect(openedBody()).toBe("## Description\n\nThe timer stops");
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

  it("says so, and stays, when the screenshot cannot be shared", async () => {
    mockShare.mockImplementation(async () => {
      throw new Error("no share sheet");
    });
    await openReport();
    await describeBug("The timer stops");
    await submit();
    expect(screen.getByText("Could not share the screenshot. Turn it off to open the issue without it.")).toBeTruthy();
    expect(mockOpened).toEqual([]);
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
