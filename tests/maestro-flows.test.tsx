import { render, screen, within } from "@testing-library/react-native";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import HomeScreen from "../app/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { SettingsScreen } from "../src/components/SettingsScreen";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { GOAL_PROFILES } from "../src/domain/program";
import { WEIGHT_UNITS } from "../src/domain/units";

jest.mock("expo-router", () => ({ useFocusEffect: () => undefined, useRouter: () => ({ push: () => undefined }) }));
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

/** The text a command selects an element by: `tapOn: "X"` or `tapOn: { text: "X" }`. */
const selected = (selector: unknown): unknown =>
  typeof selector === "object" && selector !== null ? (selector as { text?: unknown }).text : selector;

/**
 * The taps on one of `rows` that do not come right after a `scrollUntilVisible` for the same row, in any list of commands,
 * nested ones too. Only a row selected by its exact name is seen, not by a regex or an id.
 */
const unscrolledTaps = (node: unknown, rows: string[]): string[] => {
  if (typeof node !== "object" || node === null) return [];
  const nested = Object.values(node).flatMap((child) => unscrolledTaps(child, rows));
  if (!Array.isArray(node)) return nested;
  const own = node.flatMap((command: { tapOn?: unknown } | null, i) => {
    const tapped = selected(command?.tapOn);
    const before = node[i - 1] as { scrollUntilVisible?: { element?: unknown } } | undefined;
    const scrolled = selected(before?.scrollUntilVisible?.element);
    return typeof tapped === "string" && rows.includes(tapped) && scrolled !== tapped ? [tapped] : [];
  });
  return [...own, ...nested];
};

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

/** The rows of Settings that open another screen. */
const LEAVING = ["Backup and export", "Import from Lyfta"];

/**
 * After a tap on Settings, each `tapOn`, `assertVisible` and `extendedWaitUntil` for something `below` the fold that
 * does not come right after a `scrollUntilVisible` for the same selector. Settings is left by a tap on one of its `LEAVING` rows, `back`, `stopApp`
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
    const before = asSelector((node[i - 1] as { scrollUntilVisible?: { element?: unknown } } | undefined)?.scrollUntilVisible?.element);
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
  typeof node === "string" ? node : (node as { children: unknown[] }).children.map(textOf).join("");

/**
 * The first screen of Settings on the CI emulator holds the units and the Goal Profiles (the `journey` screenshot of
 * run 49261605433); every other line of text, row and marked part of the screen is below it.
 */
const settingsBelowTheFold = async (): Promise<BelowTheFold> => {
  await render(
    <AppDataProvider api={createAppDataApi(openTestDatabase(), [])}>
      <SettingsScreen />
    </AppDataProvider>,
  );
  const body = within(screen.getByTestId("screen-body"));
  const firstScreen: string[] = ["Units", ...WEIGHT_UNITS, "Goal Profile", ...GOAL_PROFILES];
  const rows = [...body.getAllByRole("radio"), ...body.getAllByRole("button")];
  return {
    texts: [...body.getAllByText(/.*/).map(textOf), ...rows.map((row) => String(row.props.accessibilityLabel))].filter(
      (name) => !firstScreen.includes(name),
    ),
    ids: body.getAllByTestId(/.*/).map((part) => String(part.props.testID)),
  };
};

/** What Home scrolls through on a fresh install; the footer is pinned and needs no scrolling. */
const homeRows = async (): Promise<string[]> => {
  await render(
    <AppDataProvider api={createAppDataApi(openTestDatabase(), [])}>
      <HomeScreen />
    </AppDataProvider>,
  );
  return within(screen.getByTestId("screen-body"))
    .getAllByRole("button")
    .map((button) => String(button.props.accessibilityLabel));
};

// The CI emulator is 320×640 dp, so a row of Home may be below the fold, and Maestro does not scroll to what it taps.
describe("Maestro flows", () => {
  it("scroll to a row of Home before tapping it", async () => {
    const rows = await homeRows();
    expect(rows).toEqual(expect.arrayContaining(["Record Weigh-in", "Programs", "Exercises", "History", "Analytics", "Settings"]));
    const taps = readFlows().flatMap(([file, flow]) => unscrolledTaps(flow, rows).map((row) => `${file}: ${row}`));
    expect(taps).toEqual([]);
  });

  it.each([
    ["no scroll", `- tapOn: "Settings"`, ["Settings"]],
    ["unquoted", `- tapOn: Settings`, ["Settings"]],
    ["by text", `- tapOn:\n    text: 'Settings'`, ["Settings"]],
    ["a scroll to another row", `- scrollUntilVisible:\n    element: "History"\n- tapOn: "Settings"`, ["Settings"]],
    ["a step between scroll and tap", `- scrollUntilVisible:\n    element: "Settings"\n- back\n- tapOn: "Settings"`, ["Settings"]],
    ["inside runFlow", `- runFlow:\n    when:\n      visible: "Next Up"\n    commands:\n      - tapOn: "Settings"`, ["Settings"]],
    ["inside retry", `- retry:\n    commands:\n      - back\n      - tapOn: "History"`, ["History"]],
    ["scrolled, element by text", `- scrollUntilVisible:\n    element:\n      text: "Settings"\n- tapOn: "Settings"`, []],
    ["not a row of Home", `- tapOn: "Start freestyle"\n- tapOn: "Exercises Push A"`, []],
  ])("catch a tap on a row of Home: %s", async (_, commands, expected) => {
    const rows = await homeRows();
    expect(unscrolledTaps(parseYaml([`appId: a\n---\n${commands}\n`]), rows)).toEqual(expected);
  });

  it("scroll to what is below the first screen of Settings before looking for it", async () => {
    const below = await settingsBelowTheFold();
    expect(below.texts).toEqual(expect.arrayContaining(["Training Experience", "Beginner", "Advanced", "Import from Lyfta"]));
    expect(below.ids).toEqual(expect.arrayContaining(["default-rest", "default-rest-controls"]));
    const found = readFlows().flatMap(([file, flow]) => unscrolledOnSettings(flow, below).map((name) => `${file}: ${name}`));
    expect(found).toEqual([]);
  });

  const open = `- tapOn: "Settings"`;
  it.each([
    ["a wait by id", `${open}\n- extendedWaitUntil:\n    visible:\n      id: "default-rest"`, ["default-rest"]],
    ["an assert", `${open}\n- assertVisible: "Advanced"`, ["Advanced"]],
    ["a tap, both by regex", `- tapOn: "Settings.*"\n- tapOn: "Backup and export.*"`, ["Backup and export.*"]],
    ["a heading", `${open}\n- assertVisible: "Training Experience"`, ["Training Experience"]],
    ["a heading by regex", `${open}\n- extendedWaitUntil:\n    visible: "Default rest.*"`, ["Default rest.*"]],
    ["a caption", `${open}\n- assertVisible: "Rest after a set.*"`, ["Rest after a set.*"]],
    ["a row's subtitle", `${open}\n- tapOn: "Save or restore a Backup.*"`, ["Save or restore a Backup.*"]],
    ["by text and state", `${open}\n- assertVisible:\n    text: "Intermediate"\n    checked: true`, ["Intermediate"]],
    ["in another case", `${open}\n- tapOn: "import from lyfta"`, ["import from lyfta"]],
    [
      "a scroll to another row",
      `${open}\n- scrollUntilVisible:\n    element: "Advanced"\n- tapOn: "Import from Lyfta"`,
      ["Import from Lyfta"],
    ],
    ["inside runFlow", `${open}\n- runFlow:\n    commands:\n      - tapOn: "Add 15 seconds.*"`, ["Add 15 seconds.*"]],
    ["opened inside retry", `- retry:\n    commands:\n      - tapOn: "Settings"\n      - tapOn: "Beginner"`, ["Beginner"]],
    ["scrolled", `${open}\n- scrollUntilVisible:\n    element:\n      id: "default-rest"\n- assertVisible:\n    id: "default-rest"`, []],
    ["on the first screen", `${open}\n- assertVisible: "Goal Profile"\n- tapOn: "Fat Loss"`, []],
    ["before Settings", `- tapOn: "Intermediate"\n${open}`, []],
    ["after going back", `${open}\n- back\n- tapOn: "Intermediate"`, []],
    [
      "after leaving by a row",
      `${open}\n- scrollUntilVisible:\n    element: "Import from Lyfta"\n- tapOn: "Import from Lyfta"\n- assertVisible: "Advanced"`,
      [],
    ],
  ])("catch what is below the first screen of Settings: %s", async (_, commands, expected) => {
    const below = await settingsBelowTheFold();
    expect(unscrolledOnSettings(parseYaml([`appId: a\n---\n${commands}\n`]), below)).toEqual(expected);
  });
});
