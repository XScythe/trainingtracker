import { render, screen, within } from "@testing-library/react-native";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import HomeScreen from "../app/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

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
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".yaml"));
    const flows = parseYaml(files.map((file) => readFileSync(path.join(root, file), "utf8")));
    const taps = flows.flatMap((flow, i) => unscrolledTaps(flow, rows).map((row) => `${files[i]}: ${row}`));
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
});
