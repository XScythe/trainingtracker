// test-inputs: .maestro app
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import RootLayout from "../app/_layout";
import { AnalyticsScreen } from "../src/components/AnalyticsScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { OneRepMaxChart } from "../src/components/OneRepMaxChart";
import { ProgramEditor } from "../src/components/ProgramEditor";
import { ProgramsScreen } from "../src/components/ProgramsScreen";
import { ReorderSheet } from "../src/components/session/ReorderSheet";
import { SettingsScreen } from "../src/components/SettingsScreen";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg, WEIGHT_UNITS } from "../src/domain/units";

const mockPush = jest.fn();

// Past its gates the root layout shows Train, as a fresh install does.
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({}),
  useNavigation: () => ({ setParams: () => {} }),
  DarkTheme: { colors: {} },
  ThemeProvider: ({ children }: { children: unknown }) => children,
  Stack: Object.assign(
    () => {
      const Train = jest.requireActual("../app/(tabs)/(train)/index").default;
      return <Train />;
    },
    { Screen: () => null },
  ),
}));
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: () => Promise.resolve(), hideAsync: () => Promise.resolve() }));
jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => ({ success: true }) }));
jest.mock("../src/data/client", () => ({ openAppDatabase: () => jest.requireActual("../src/data/testing").openTestDatabase() }));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.setTimeout(60000);

const root = path.join(__dirname, "..", ".maestro");

/** Each text as YAML, read by Bun's parser: a flow is two documents, its header and its commands. */
const parseYaml = (texts: string[]): unknown[] =>
  JSON.parse(
    execFileSync("bun", ["-e", "console.log(JSON.stringify(JSON.parse(await Bun.stdin.text()).map((t) => Bun.YAML.parse(t))))"], {
      input: JSON.stringify(texts),
      encoding: "utf8",
    }),
  ) as unknown[];

/** Every flow and subflow, by its file name, as its two documents. */
const readFlows = (): [string, unknown][] => {
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".yaml"));
  return parseYaml(files.map((file) => readFileSync(path.join(root, file), "utf8"))).map((flow, i) => [files[i] ?? "", flow]);
};

type Selector = { text?: string; id?: string };
const asSelector = (selector: unknown): Selector => (typeof selector === "string" ? { text: selector } : (selector ?? {}));

/** What Settings shows only after a scroll: its lines of text, its rows' accessible names and its `testID`s. */
type BelowTheFold = { texts: string[]; ids: string[] };

/** Whether Maestro could select one of `below` by it: a selector is a regex for the whole text or id. */
const isBelow = ({ text, id }: Selector, below: BelowTheFold): boolean => {
  const [pattern, names] = id === undefined ? [text, below.texts] : [id, below.ids];
  return pattern !== undefined && names.some((name) => new RegExp(`^(?:${pattern})$`, "i").test(name));
};

/** Whether a command only brings what was scrolled to out from under the bars. */
const clears = (command: unknown): boolean => {
  const { runFlow } = (command ?? {}) as { runFlow?: unknown };
  return typeof runFlow === "string" && runFlow.startsWith("subflows/clear-of-");
};

/** Whether a command only moves what is on screen, or waits for it to stand still. */
const moves = (command: unknown): boolean =>
  command === "waitForAnimationToEnd" || (typeof command === "object" && command !== null && "swipe" in command);

/** The rows of Settings that open another screen. */
const LEAVING = ["Gym Profiles", "Backup and export", "Import from Lyfta", "Exercise Mappings", "Report a bug"];

/**
 * After a tap on Settings, each `tapOn`, `assertVisible` and `extendedWaitUntil` for something `below` the fold that
 * does not come right after a `scrollUntilVisible` for the same selector, or the subflow that clears it of the bars. Settings is left by a tap on one of its `LEAVING` rows, `back`, `stopApp`
 * or `launchApp`; nested command lists start where their parent is.
 */
const unscrolledOnSettings = (node: unknown, below: BelowTheFold, onSettings = false): string[] => {
  if (typeof node !== "object" || node === null) return [];
  if (!Array.isArray(node)) return Object.values(node).flatMap((child) => unscrolledOnSettings(child, below, onSettings));
  let on = onSettings;
  return node.flatMap((command: unknown, i) => {
    const { tapOn, assertVisible, extendedWaitUntil } = (command ?? {}) as {
      tapOn?: unknown;
      assertVisible?: unknown;
      extendedWaitUntil?: { visible?: unknown };
    };
    const target = asSelector(tapOn ?? assertVisible ?? extendedWaitUntil?.visible);
    const scroll = node[clears(node[i - 1]) ? i - 2 : i - 1] as { scrollUntilVisible?: { element?: unknown } } | undefined;
    const before = asSelector(scroll?.scrollUntilVisible?.element);
    const scrolled = before.text === target.text && before.id === target.id;
    const found = on && isBelow(target, below) && !scrolled ? [String(target.id ?? target.text)] : [];
    const nested = unscrolledOnSettings(command, below, on);
    if (tapOn !== undefined && isBelow(asSelector(tapOn), { texts: ["Settings"], ids: [] })) on = true;
    const left = tapOn !== undefined && isBelow(asSelector(tapOn), { texts: LEAVING, ids: [] });
    if (left || command === "back" || command === "stopApp" || command === "launchApp") on = false;
    return [...found, ...nested];
  });
};

/** The words of a rendered element, as one line. */
const textOf = (node: unknown): string =>
  // internals-ok: lists every line of text a screen renders, so a flow that waits for text below the fold fails; no query does.
  typeof node === "string" ? node : (node as { children: unknown[] }).children.map(textOf).join("");

/**
 * The first screen of Settings on the CI emulator holds its first card, of the training's settings; every other line of text, row and
 * marked part of the screen is below it.
 */
const settingsBelowTheFold = async (): Promise<BelowTheFold> => {
  await render(
    <AppDataProvider api={createAppDataApi(openTestDatabase(), [])}>
      <SettingsScreen />
    </AppDataProvider>,
  );
  const body = within(screen.getByTestId("screen-body"));
  const firstScreen: string[] = [
    "Training",
    "Units",
    ...WEIGHT_UNITS,
    "Week starts",
    "Week starts: Monday",
    "Monday",
    "Goal Profile",
    "Goal Profile: Not chosen",
    "Training Experience",
    "Training Experience: Not chosen",
    "Not chosen",
    "Gym Profiles",
  ];
  const rows = (["radio", "button", "switch"] as const).flatMap((role) => body.getAllByRole(role));
  return {
    texts: [...body.getAllByText(/.*/).map(textOf), ...rows.map((row) => String(row.props.accessibilityLabel))].filter(
      (name) => !firstScreen.includes(name),
    ),
    ids: body.queryAllByTestId(/.*/).map((part) => String(part.props.testID)),
  };
};

/** The first element a Maestro selector would match: a regex for the whole of an accessible name or a text. */
const onScreen = (pattern: string) => {
  const name = new RegExp(`^(?:${pattern})$`, "i");
  return [
    ...screen.queryAllByRole("button", { name }),
    ...screen.queryAllByRole("radio", { name }),
    ...screen.queryAllByLabelText(name),
    ...screen.queryAllByText(name),
  ][0];
};

const mustFind = (pattern: string) => {
  const element = onScreen(pattern);
  if (!element) throw new Error(`"${pattern}" is not on screen`);
  return element;
};

type Command = {
  runFlow?: string | { when: { visible: string }; commands: unknown[] };
  extendedWaitUntil?: { visible: string | { id: string } };
  scrollUntilVisible?: { element: string };
  assertVisible?: string;
  tapOn?: string | { id?: string };
  inputText?: string;
  takeScreenshot?: string;
};

/** A subflow by its path from any flow, e.g. `subflows/launch.yaml` or, from beside it, `launch.yaml`. */
const isLaunch = (command: unknown): boolean => {
  const { runFlow } = command as Command;
  return typeof runFlow === "string" && path.basename(runFlow) === "launch.yaml";
};

/**
 * Runs a flow's commands against the app on a fresh install until it has waited for Train's "Next Up". It knows only the
 * commands the first-run screens have needed so far, and throws at any other.
 */
const passFirstRun = async (commands: unknown[]): Promise<void> => {
  let field: ReturnType<typeof mustFind> | undefined;
  let train = false;
  const run = async (list: unknown[]): Promise<void> => {
    for (const command of list) {
      if (train) return;
      const { runFlow, extendedWaitUntil, scrollUntilVisible, tapOn, inputText, takeScreenshot } = command as Command;
      if (isLaunch(command)) await render(<RootLayout />);
      else if (typeof runFlow === "object") {
        if (onScreen(runFlow.when.visible)) await run(runFlow.commands);
      } else if (extendedWaitUntil) {
        mustFind(extendedWaitUntil.visible as string);
        train = extendedWaitUntil.visible === "Next Up";
      } else if (scrollUntilVisible) mustFind(scrollUntilVisible.element);
      else if (tapOn !== undefined) {
        field = mustFind(tapOn as string);
        await fireEvent.press(field);
      } else if (command === "eraseText" || inputText !== undefined) {
        if (!field) throw new Error("no field to type in");
        await fireEvent.changeText(field, inputText ?? "");
      } else if (takeScreenshot === undefined) throw new Error(`unknown first-run command: ${JSON.stringify(command)}`);
    }
  };
  await run(commands);
  if (!train) throw new Error('the flow never waits for "Next Up"');
};

/** The commands of each flow that clears the app's data itself, and so types through the first-run screens. */
const firstRunFlows = (): [string, unknown[]][] =>
  readFlows().flatMap(([file, flow]): [string, unknown[]][] => {
    const commands = (flow as unknown[])[1] as unknown[];
    return commands.some(isLaunch) ? [[file, commands]] : [];
  });

describe("Maestro flows on a fresh install", () => {
  it("get from each first-run screen to Train", async () => {
    const flows = firstRunFlows();
    expect(flows.map(([file]) => file).sort()).toEqual([
      "keyboard-footer.yaml",
      "starter-program.yaml",
      path.join("subflows", "start.yaml"),
    ]);
    for (const [file, commands] of flows) {
      await passFirstRun(commands).catch((error: unknown) => {
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      });
      await screen.unmount();
    }
  });

  it("clear the app's data only in the launch subflow, so none reaches a first-run screen another way", () => {
    const clearing = readFlows().filter(([, flow]) => JSON.stringify(flow).includes('"clearState"'));
    expect(clearing.map(([file]) => file)).toEqual([path.join("subflows", "launch.yaml")]);
  });

  const units = `- tapOn: "Continue"`;
  const goal = `- tapOn: "Hypertrophy"\n- tapOn: "Continue"`;
  const experience = `- tapOn: "Intermediate"\n- tapOn: "Continue"`;
  const weighIn = `- tapOn: "Commercial gym"\n- tapOn: "Skip"`;
  const gym = `${weighIn}\n- tapOn: "Skip"`;
  const home = `- extendedWaitUntil:\n    visible: "Next Up"`;
  const gymWait = `- extendedWaitUntil:\n    visible: "Set up your first Gym Profile"`;

  it.each([
    ["neither new step", [units, gymWait, gym, home], '"Set up your first Gym Profile" is not on screen'],
    ["no Training Experience step", [units, goal, gymWait, gym, home], '"Set up your first Gym Profile" is not on screen'],
    ["no Goal Profile step", [units, experience, gym, home], '"Intermediate" is not on screen'],
    ["Continue with no Goal Profile chosen", [units, units, experience, gym, home], '"Intermediate" is not on screen'],
    ["Continue with no Training Experience chosen", [units, goal, units, gym, home], '"Commercial gym" is not on screen'],
    [
      "a guard on another screen, which skips the step",
      [units, `- runFlow:\n    when:\n      visible: "Next Up"\n    commands:\n      - tapOn: "Hypertrophy"`, gym, home],
      '"Commercial gym" is not on screen',
    ],
    ["no Starter Program step", [units, goal, experience, weighIn, home], '"Next Up" is not on screen'],
    ["no wait for Home", [units, goal, experience, gym], 'the flow never waits for "Next Up"'],
    ["a command it does not know", [units, "- back"], 'unknown first-run command: "back"'],
  ])("are caught with %s", async (_, steps, message) => {
    const [flow] = parseYaml([`appId: a\n---\n- runFlow: subflows/launch.yaml\n${steps.join("\n")}\n`]);
    await expect(passFirstRun((flow as unknown[])[1] as unknown[])).rejects.toThrow(message);
  });
});

// The CI emulator is 320×640 dp, so a row of Settings may be below the fold, and Maestro does not scroll to what it taps.
describe("Maestro flows", () => {
  it("scroll to what is below the first screen of Settings before looking for it", async () => {
    const below = await settingsBelowTheFold();
    expect(below.texts).toEqual(expect.arrayContaining(["Rest between sets", "Vibrate at the end of a rest", "Import from Lyfta"]));
    const found = readFlows().flatMap(([file, flow]) => unscrolledOnSettings(flow, below).map((name) => `${file}: ${name}`));
    expect(found).toEqual([]);
  });

  const open = `- tapOn: "Settings"`;
  it.each([
    ["an assert", `${open}\n- assertVisible: "Exercise Mappings"`, ["Exercise Mappings"]],
    ["a tap, both by regex", `- tapOn: "Settings.*"\n- tapOn: "Backup and export.*"`, ["Backup and export.*"]],
    ["a heading", `${open}\n- assertVisible: "Rest between sets"`, ["Rest between sets"]],
    ["a heading by regex", `${open}\n- extendedWaitUntil:\n    visible: "Default rest.*"`, ["Default rest.*"]],
    ["a shown label", `${open}\n- assertVisible: "Vibrate at the end"`, ["Vibrate at the end"]],
    ["a row's subtitle", `${open}\n- tapOn: "1m 30.*"`, ["1m 30.*"]],
    ["by text and state", `${open}\n- assertVisible:\n    text: "Adapt to each set"\n    checked: true`, ["Adapt to each set"]],
    ["in another case", `${open}\n- tapOn: "import from lyfta"`, ["import from lyfta"]],
    [
      "a scroll to another row",
      `${open}\n- scrollUntilVisible:\n    element: "Exercise Mappings"\n- tapOn: "Import from Lyfta"`,
      ["Import from Lyfta"],
    ],
    ["inside runFlow", `${open}\n- runFlow:\n    commands:\n      - tapOn: "Default rest: .*"`, ["Default rest: .*"]],
    ["opened inside retry", `- retry:\n    commands:\n      - tapOn: "Settings"\n      - tapOn: "Report a bug"`, ["Report a bug"]],
    ["scrolled", `${open}\n- scrollUntilVisible:\n    element: "Default rest"\n- assertVisible: "Default rest"`, []],
    ["on the first screen", `${open}\n- assertVisible: "Goal Profile"\n- tapOn: "Training Experience: .*"`, []],
    ["before Settings", `- tapOn: "Exercise Mappings"\n${open}`, []],
    ["after going back", `${open}\n- back\n- tapOn: "Exercise Mappings"`, []],
    [
      "after leaving by a row",
      `${open}\n- scrollUntilVisible:\n    element: "Import from Lyfta"\n- tapOn: "Import from Lyfta"\n- assertVisible: "Exercise Mappings"`,
      [],
    ],
  ])("catch what is below the first screen of Settings: %s", async (_, commands, expected) => {
    const below = await settingsBelowTheFold();
    expect(unscrolledOnSettings(parseYaml([`appId: a\n---\n${commands}\n`]), below)).toEqual(expected);
  });
});

/** The text a command selects an element by: `tapOn: "X"` or `tapOn: { text: "X" }`. */
const selected = (selector: unknown): unknown =>
  typeof selector === "object" && selector !== null ? (selector as { text?: unknown }).text : selector;

/**
 * Each `tapOn` and `assertVisible` of a sheet's action that is not reached by a `scrollUntilVisible` for it, in any list of
 * commands, nested ones too; a `takeScreenshot` between them scrolls nothing.
 */
const unscrolledActions = (node: unknown, action: string): string[] => {
  if (typeof node !== "object" || node === null) return [];
  const nested = Object.values(node).flatMap((child) => unscrolledActions(child, action));
  if (!Array.isArray(node)) return nested;
  let scrolled = false;
  const own = node.flatMap((command: { tapOn?: unknown; assertVisible?: unknown; scrollUntilVisible?: { element?: unknown } } | null) => {
    const target = selected(command?.tapOn ?? command?.assertVisible);
    const found = target === action && !scrolled ? [action] : [];
    const screenshot = typeof command === "object" && command !== null && "takeScreenshot" in command;
    if (!screenshot) scrolled = selected(command?.scrollUntilVisible?.element) === action;
    return found;
  });
  return [...own, ...nested];
};

// The Set Prescription sheet shows at most 416 dp of its form on the 320×640 dp CI emulator, less over a keyboard, and its
// Save is last in it.
describe("Maestro flows reach the Set Prescription sheet's action", () => {
  const SAVE = "Save Set Prescription";

  it("by scrolling to it before they look for or tap it", () => {
    const flows = readFlows();
    const using = flows.filter(([, flow]) => JSON.stringify(flow).includes(SAVE)).map(([file]) => file);
    expect(using.sort()).toEqual(["keyboard-footer.yaml", "program-builder.yaml"]);
    expect(flows.flatMap(([file, flow]) => unscrolledActions(flow, SAVE).map(() => file))).toEqual([]);
  });

  const scroll = `- scrollUntilVisible:\n    element: "${SAVE}"`;
  it.each([
    ["a tap", `- tapOn: "${SAVE}"`, 1],
    ["an assert", `- assertVisible: "${SAVE}"`, 1],
    ["by text", `- tapOn:\n    text: "${SAVE}"`, 1],
    ["a step between", `${scroll}\n- back\n- tapOn: "${SAVE}"`, 1],
    ["a scroll to something else", `- scrollUntilVisible:\n    element: "Sets"\n- tapOn: "${SAVE}"`, 1],
    ["inside runFlow", `- runFlow:\n    commands:\n      - tapOn: "${SAVE}"`, 1],
    ["scrolled", `${scroll}\n- tapOn: "${SAVE}"`, 0],
    ["scrolled, then a screenshot", `${scroll}\n- takeScreenshot: sheet\n- assertVisible: "${SAVE}"`, 0],
  ])("catches %s", (_, commands, found) => {
    expect(unscrolledActions(parseYaml([`appId: a\n---\n${commands}\n`]), SAVE)).toHaveLength(found);
  });
});

/** Each flow's commands, by its file name. */
const commandsOf = () => new Map(readFlows().map(([file, flow]) => [file, (flow as unknown[])[1] as Command[]]));

// A flow stops at its first selector that matches nothing, so CI names one of these at a time.
describe("Maestro flows reach Start Session from Programs", () => {
  it("session-report.yaml selects only what Programs and the Program show", async () => {
    const commands = commandsOf().get("session-report.yaml")!;
    const from = commands.findIndex(({ tapOn }) => tapOn === "Programs");
    const to = commands.findIndex(({ tapOn }) => tapOn === "Start Session Push A");
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    const api = createAppDataApi(openTestDatabase(), []);
    const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
    api.setActiveProgram(program.id);
    const template = api.addWorkoutTemplate(program.id, "Push A");
    api.addWorkoutTemplate(program.id, "Pull A");
    const show = (element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);

    // Presses what the commands tap, finding what they scroll to on the way.
    const run = async (list: Command[]) => {
      for (const { tapOn, scrollUntilVisible } of list) {
        if (scrollUntilVisible) mustFind(scrollUntilVisible.element);
        if (typeof tapOn === "string") await fireEvent.press(mustFind(tapOn));
      }
    };
    // The first tap is the Program's row, which opens the Program.
    await show(<ProgramsScreen />);
    await run(commands.slice(from + 1, from + 2));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/programs/[id]", params: { id: program.id } });
    await screen.unmount();
    await show(<ProgramEditor program={program} />);
    await run(commands.slice(from + 2, to + 1));
    const started = api.getUnfinishedSession()!;
    expect(started.workoutTemplateId).toBe(template.id);
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/[id]", params: { id: started.id } });
  });
});

const CHART_LABEL = /^Estimated 1RM chart/;

/** The text selectors of a flow that are for the Estimated 1RM chart, by what it says it draws. */
const chartSelectors = (commands: Command[]) =>
  commands.flatMap(({ scrollUntilVisible, assertVisible, extendedWaitUntil }) =>
    [scrollUntilVisible?.element, assertVisible, extendedWaitUntil?.visible].filter(
      (selector): selector is string => typeof selector === "string" && CHART_LABEL.test(selector),
    ),
  );

describe("Maestro flows' Estimated 1RM charts", () => {
  /** How many finished Sessions of the Exercise each flow has when it looks for its chart. */
  const SESSIONS = { "analytics.yaml": 1, "personal-record.yaml": 2 };

  it("are waited for by these flows only", () => {
    const flows = [...commandsOf()].filter(([, commands]) => chartSelectors(commands).length > 0).map(([file]) => file);
    expect(flows.sort()).toEqual(Object.keys(SESSIONS));
  });

  it.each(Object.entries(SESSIONS))("%s waits for what a chart of %i Sessions says", async (file, count) => {
    const points = Array.from({ length: count }, (_, i) => ({ sessionId: `s${i}`, startedAt: i * 86_400_000, kg: kg(76 + i) }));
    await render(<OneRepMaxChart points={points} unit="kg" />);
    const selectors = chartSelectors(commandsOf().get(file)!);
    expect(selectors.filter((selector) => !onScreen(selector))).toEqual([]);
  });

  it("scrolls to the Trend Weight card of Insights: the week's Insights fill the first screen of the CI emulator", () => {
    // Run 49548553601: `extendedWaitUntil` for "Trend Weight" timed out, the card sits below the Insights card.
    const commands = commandsOf().get("analytics.yaml")!;
    const waited = commands.filter(({ extendedWaitUntil }) => extendedWaitUntil?.visible === "Trend Weight");
    const scrolled = commands.filter(({ scrollUntilVisible }) => scrollUntilVisible?.element === "Trend Weight");
    expect(waited).toEqual([]);
    expect(scrolled).toHaveLength(1);
  });

  it("finds on Insights everything analytics.yaml looks for there, with its one Session", async () => {
    const api = createAppDataApi(openTestDatabase());
    api.setWeightUnit("kg");
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
    api.createGymProfile({ ...presetSettings("commercial"), name: "Gym" });
    const session = api.startSession({ workoutTemplateId: null });
    const bench = api.addSessionExercise(session.id, "Barbell_Bench_Press_-_Medium_Grip");
    for (let set = 0; set < 2; set++)
      api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    api.finishSession(session.id);
    await render(
      <AppDataProvider api={api}>
        <AnalyticsScreen />
      </AppDataProvider>,
    );

    const commands = commandsOf().get("analytics.yaml")!;
    const opened = commands.findIndex(({ tapOn }) => typeof tapOn === "object" && tapOn.id === "tab-insights");
    expect(opened).toBeGreaterThan(-1);
    for (const command of commands.slice(opened + 1)) {
      const { extendedWaitUntil, scrollUntilVisible, assertVisible, tapOn, takeScreenshot } = command;
      if (typeof extendedWaitUntil?.visible === "object") screen.getByTestId(extendedWaitUntil.visible.id);
      else if (extendedWaitUntil) mustFind(extendedWaitUntil.visible);
      else if (scrollUntilVisible) mustFind(scrollUntilVisible.element);
      else if (assertVisible !== undefined) mustFind(assertVisible);
      else if (typeof tapOn === "string") await fireEvent.press(mustFind(tapOn));
      else if (takeScreenshot === undefined && !clears(command) && !moves(command))
        throw new Error(`unknown command: ${JSON.stringify(command)}`);
    }
  });
});

/** The flow and `takeScreenshot` that show each route file of the app, `_layout` files apart. */
const SHOWN_BY: Record<string, [flow: string, screenshot: string]> = {
  "(tabs)/(train)/index": ["home.yaml", "train"],
  "(tabs)/(body)/body-weight": ["weigh-in.yaml", "body-weight"],
  "(tabs)/(insights)/analytics": ["analytics.yaml", "insights"],
  "(tabs)/(body)/weigh-ins/new": ["weigh-in.yaml", "record-weigh-in"],
  "(tabs)/(body)/weigh-ins/[id]": ["weigh-in.yaml", "weigh-in"],
  "(tabs)/(train)/settings": ["gym-profiles.yaml", "settings"],
  "(tabs)/(train)/backup": ["backup.yaml", "backup-and-export"],
  "(tabs)/(train)/import": ["lyfta-import.yaml", "lyfta-import"],
  "(tabs)/(train)/exercise-mappings": ["lyfta-import.yaml", "exercise-mappings"],
  "(tabs)/(train)/gym-profiles/index": ["gym-profiles.yaml", "gym-profiles"],
  "(tabs)/(train)/gym-profiles/[id]": ["gym-profiles.yaml", "gym-profile-editor"],
  "(tabs)/(train)/exercises/index": ["exercise-library.yaml", "exercise-library"],
  "(tabs)/(train)/exercises/new": ["keyboard-footer.yaml", "new-custom-exercise"],
  "(tabs)/(train)/exercises/[id]": ["exercise-library.yaml", "exercise-detail"],
  "(tabs)/(train)/exercises/edit/[id]": ["keyboard-footer.yaml", "edit-exercise"],
  "(tabs)/(train)/programs/index": ["program-builder.yaml", "programs"],
  "(tabs)/(train)/programs/new": ["program-builder.yaml", "program-form"],
  "(tabs)/(train)/programs/starter": ["program-builder.yaml", "starter-program-from-train"],
  "(tabs)/(train)/programs/[id]": ["program-builder.yaml", "program-builder"],
  "(tabs)/(train)/workout-templates/[id]/index": ["program-builder.yaml", "exercise-slots"],
  "(tabs)/(train)/workout-templates/[id]/add-exercise": ["program-builder.yaml", "add-exercise"],
  "(tabs)/(train)/sessions/start": ["gym-profiles.yaml", "start-session"],
  "(tabs)/(train)/sessions/[id]/index": ["session.yaml", "session-live"],
  "(tabs)/(train)/sessions/[id]/add-exercise": ["personal-record.yaml", "add-exercise-session"],
  "(tabs)/(train)/sessions/[id]/add-cardio": ["session.yaml", "add-cardio"],
  "(tabs)/(train)/sessions/[id]/edit-cardio": ["session.yaml", "edit-cardio"],
  "(tabs)/(train)/sessions/[id]/swap": ["session.yaml", "swap-exercise"],
  "(tabs)/(train)/sessions/[id]/report": ["session-report.yaml", "session-report"],
  "(tabs)/(train)/history/[id]": ["session-report.yaml", "history-session-detail"],
  "(tabs)/(train)/history/compare/[id]": ["session-report.yaml", "session-compare"],
  "weekly-review": ["weekly-review.yaml", "weekly-review"],
  "report-bug": ["bug-report.yaml", "bug-report-screenshot"],
  "+not-found": ["home.yaml", "not-found"],
};

describe("Maestro screenshots", () => {
  const app = path.join(__dirname, "..", "app");
  const routes = readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && !file.endsWith("_layout.tsx"))
    .map((file) => file.replace(/\.tsx$/, ""));

  it("name the screenshot that shows each route file", () => {
    expect(routes.sort()).toEqual(Object.keys(SHOWN_BY).sort());
  });

  it.each(Object.entries(SHOWN_BY))("%s is taken", (_route, [flow, screenshot]) => {
    expect(
      commandsOf()
        .get(flow)!
        .map((command) => command.takeScreenshot),
    ).toContain(screenshot);
  });
});

/** Every selector a flow taps, at any depth of its commands. */
const tappedSelectors = (node: unknown): Selector[] => {
  if (typeof node !== "object" || node === null) return [];
  if (Array.isArray(node)) return node.flatMap(tappedSelectors);
  const { tapOn, ...rest } = node as { tapOn?: unknown };
  return [...(tapOn === undefined ? [] : [asSelector(tapOn)]), ...Object.values(rest).flatMap(tappedSelectors)];
};

/** Words that a screen's header title and its own button both show, so that a tap by text may land on the title. */
const SHARED_BY_TITLE_AND_BUTTON = ["Start Session"];

/** The taps of `commands` that select `words` by text: a regex for the whole text, in any case. */
const tapsByText = (commands: unknown, words: string) =>
  tappedSelectors(commands).filter(({ text }) => text !== undefined && new RegExp(`^(?:${text})$`, "i").test(words));

describe("Maestro flows' taps", () => {
  it.each(SHARED_BY_TITLE_AND_BUTTON)('never select "%s" by its text, which the header title shows too', (words) => {
    const found = readFlows().flatMap(([file, flow]) => tapsByText(flow, words).map(() => file));
    expect(found).toEqual([]);
  });

  it.each([
    ["a string", `- tapOn: "Start Session"`, 1],
    ["a regex", `- tapOn: "Start .*"`, 1],
    ["another case", `- tapOn: "start session"`, 1],
    ["a text selector", `- tapOn:\n    text: "Start Session"\n    index: 1`, 1],
    ["inside retry", `- retry:\n    commands:\n      - tapOn: "Start Session"`, 1],
    ["by id", `- tapOn:\n    id: "start-session"`, 0],
    ["a Workout Template's button", `- tapOn: "Start Session Push A"`, 0],
  ])("catch a tap on the title: %s", (_, commands, count) => {
    expect(tapsByText(parseYaml([`appId: a\n---\n${commands}\n`]), "Start Session")).toHaveLength(count);
  });
});

/** What a drag and the check after it select, of a flow's commands. */
type Drag = { from: string; moved: string; below: string };

const dragOf = (commands: Command[]): Drag => {
  const at = commands.findIndex((command) => JSON.stringify(command).includes('{"swipe":{"from":{"text":"Reorder '));
  const { swipe } = commands[at] as { swipe: { from: { text: string } } };
  const { assertVisible } = commands[at + 1] as unknown as { assertVisible: { text: string; below: string } };
  return { from: swipe.from.text, moved: assertVisible.text, below: assertVisible.below };
};

// Android names an adjustable handle by its label and then its value: "Reorder X, 1 of 2" (run 50630788826, journey 5).
describe("Maestro flows' reorder drag", () => {
  const [bench, squat] = ["Barbell Bench Press - Medium Grip", "Barbell Squat"];

  /** The handles' names as Android gives them, with the Exercises in this order. */
  const handles = async (...names: string[]) => {
    const exercises = names.map((name) => ({ id: name, exerciseId: name, exerciseName: name, supersetId: null }));
    await render(<ReorderSheet exercises={exercises as never} onReorder={() => undefined} onClose={() => undefined} />);
    const found = screen.getAllByTestId("reorder-handle").map((handle) => {
      const { accessibilityLabel, accessibilityValue } = handle.props as {
        accessibilityLabel: string;
        accessibilityValue: { text: string };
      };
      return `${accessibilityLabel}, ${accessibilityValue.text}`;
    });
    await screen.unmount();
    return found;
  };
  const matches = (pattern: string, name: string) => new RegExp(`^(?:${pattern})$`, "i").test(name);
  /** What is wrong with a drag of the first of the two Exercises below the second; nothing when it selects both orders. */
  const wrong = async ({ from, moved, below }: Drag) => {
    const before = await handles(bench, squat);
    const after = await handles(squat, bench);
    return [
      before.filter((name) => matches(from, name)).length === 1 ? null : "the drag's handle",
      after.some((name) => matches(moved, name)) ? null : "the moved handle",
      // A check that holds before the drag too would pass with nothing moved.
      before.some((name) => matches(moved, name)) ? "a check that holds with nothing moved" : null,
      after.some((name) => matches(below, name)) ? null : "the handle above it",
    ].filter(Boolean);
  };

  it("session.yaml selects the handles before and after, so that only a changed order passes", async () => {
    expect(await wrong(dragOf(commandsOf().get("session.yaml")!))).toEqual([]);
  });

  const right: Drag = { from: `Reorder ${bench}, 1 of 2`, moved: `Reorder ${bench}, 2 of 2`, below: `Reorder ${squat}, 1 of 2` };
  it.each<[string, Partial<Drag>, string[]]>([
    ["a handle without its place", { from: `Reorder ${bench}` }, ["the drag's handle"]],
    ["a moved handle without its place", { moved: `Reorder ${bench}` }, ["the moved handle"]],
    ["a moved handle by any place", { moved: `Reorder ${bench}.*` }, ["a check that holds with nothing moved"]],
    ["the old place after the move", { moved: `Reorder ${bench}, 1 of 2` }, ["the moved handle", "a check that holds with nothing moved"]],
    ["the other handle by its old place", { below: `Reorder ${squat}, 2 of 2` }, ["the handle above it"]],
  ])("catches %s", async (_, change, expected) => {
    expect(await wrong({ ...right, ...change })).toEqual(expected);
  });
});

const KEYBOARD_PACKAGE = "com.google.android.inputmethod.latin:id/";

/** The ids of the keyboard's own views that `node` selects. */
const keyboardIds = (node: unknown): string[] => {
  if (typeof node === "string") return node.startsWith(KEYBOARD_PACKAGE) ? [node.slice(KEYBOARD_PACKAGE.length)] : [];
  return typeof node === "object" && node !== null ? Object.values(node).flatMap(keyboardIds) : [];
};

// A keyboard the flows cannot find fails `assertVisible`, and makes `assertNotVisible` pass with the keyboard up. The CI
// emulator's Gboard draws its keys in `keyboard_holder` and has no `input_area` (run 50644074562, journeys 2 to 5).
describe("Maestro flows' keyboard", () => {
  it("is looked for by the view the CI emulator's keyboard draws", () => {
    const ids = readFlows().flatMap(([, flow]) => keyboardIds(flow));
    expect([...new Set(ids)]).toEqual(["keyboard_holder"]);
  });
});

/**
 * The `scrollUntilVisible`s of a flow run with the keyboard up and a rest running: both are read from the flow's own
 * commands, a set's field or `hideKeyboard` for the one, a ✓ or "Skip rest" for the other.
 */
const scrollsFromTheRestBar = (commands: unknown): string[] => {
  let keyboard = false;
  let resting = false;
  const walk = (node: unknown): string[] => {
    if (node === "hideKeyboard") keyboard = false;
    if (typeof node !== "object" || node === null) return [];
    if (Array.isArray(node)) return node.flatMap(walk);
    const { tapOn, scrollUntilVisible, ...nested } = node as { tapOn?: unknown; scrollUntilVisible?: { element?: unknown } };
    const tapped = tapOn === undefined ? "" : (asSelector(tapOn).text ?? "");
    if (/^(Load|Reps|Time|Distance)\b.* set \d/.test(tapped)) keyboard = true;
    if (/^(?:Log|Done,) set \d/.test(tapped)) resting = true;
    if (tapped === "Skip rest") resting = false;
    const found = scrollUntilVisible && keyboard && resting ? [asSelector(scrollUntilVisible.element).text ?? "an id"] : [];
    return [...found, ...Object.values(nested).flatMap(walk)];
  };
  return walk(commands);
};

// `scrollUntilVisible` swipes from the screen's centre. On the CI emulator (320×640 dp) the keyboard lifts the footer until
// the Rest Bar is there, and nothing scrolls (run 50644074562, journey 1): such a flow drags inside the list instead.
describe("Maestro flows' scrolls in a live Session", () => {
  it("never start on the Rest Bar", () => {
    const found = [...commandsOf()].flatMap(([file, commands]) => scrollsFromTheRestBar(commands).map((to) => `${file}: ${to}`));
    expect(found).toEqual([]);
  });

  const field = `- tapOn: "Load \\\\(kg\\\\) set 1 Squat"`;
  const scroll = `- scrollUntilVisible:\n    element: "Log set 2 Squat"`;
  it.each([
    ["the keyboard up and a rest running", [field, `- tapOn: "Log set 1 Squat"`, scroll], 1],
    ["a distance field", [`- tapOn: "Distance \\\\(km\\\\) set 1 Run"`, `- tapOn: "Log set 1 Run"`, scroll], 1],
    ["inside retry", [field, `- tapOn: "Log set 1 Squat"`, `- retry:\n    commands:\n      ${scroll.replace(/\n/g, "\n      ")}`], 1],
    ["the keyboard away", [field, `- tapOn: "Log set 1 Squat"`, "- hideKeyboard", scroll], 0],
    ["the rest skipped", [field, `- tapOn: "Log set 1 Squat"`, `- tapOn: "Skip rest"`, scroll], 0],
    ["no rest yet", [field, scroll], 0],
  ])("are told apart with %s", (_, commands, count) => {
    expect(scrollsFromTheRestBar(parseYaml([`appId: a\n---\n${commands.join("\n")}\n`])[0])).toHaveLength(count);
  });
});

/** A flow's `scrollUntilVisible`s for `element`, in any of its lists, each as the timeout it states. */
const scrollTimeouts = (node: unknown, element: string): (number | undefined)[] => {
  if (typeof node !== "object" || node === null) return [];
  const scroll = (node as { scrollUntilVisible?: { element?: unknown; timeout?: number } }).scrollUntilVisible;
  const own = scroll && asSelector(scroll.element).text === element ? [scroll.timeout] : [];
  return [...own, ...Object.values(node).flatMap((child) => scrollTimeouts(child, element))];
};

// `scrollUntilVisible` gives up after 20 s unless the flow says longer. These took more than half of that on the CI
// emulator, each given here with its longest time in runs 50644074562 and 50648805806; "Name" passed the first at 20.1 s
// and failed the second at 20.3 s. A scroll measured anew as slow is added here.
describe("Maestro flows' long scrolls", () => {
  it.each([
    ["keyboard-footer.yaml", "Name", 20.3],
    ["exercise-library.yaml", "Same Pattern", 14.9],
  ])("in %s to %s are given twice the %s s they have taken", (file, element, seconds) => {
    const timeouts = scrollTimeouts(commandsOf().get(file), element);
    expect(timeouts.length).toBeGreaterThan(0);
    for (const timeout of timeouts) expect(timeout).toBeGreaterThanOrEqual(2 * seconds * 1000);
  });

  const scroll = (element: string, more = "") => `- scrollUntilVisible:\n    element: ${element}${more}`;
  it.each([
    ["no timeout stated", scroll(`"Name"`), [undefined]],
    ["a selector by text", scroll(`\n      text: "Name"`, "\n    timeout: 60000"), [60000]],
    ["inside retry", `- retry:\n    commands:\n      ${scroll(`"Name"`).replace(/\n/g, "\n      ")}`, [undefined]],
    ["each of two", `${scroll(`"Name"`, "\n    timeout: 60000")}\n${scroll(`"Name"`)}`, [60000, undefined]],
    ["another element", scroll(`"Names"`), []],
  ])("are read with %s", (_, commands, timeouts) => {
    expect(scrollTimeouts(parseYaml([`appId: a\n---\n${commands}\n`])[0], "Name")).toEqual(timeouts);
  });
});
