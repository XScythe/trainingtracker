/** What LogBox shows after a dev start, over React Native's real LogBox, which jest-expo otherwise mocks. */
type Logs = Iterable<{ message: { content: string } }>;

jest.unmock("react-native/Libraries/LogBox/LogBox");
// Stands in for the router, which draws the app: its first screen is what loads react-native-css-interop's components.
jest.mock("expo-router/entry", () => require("react-native-css-interop/dist/runtime/components"));

/** Loads `start` with LogBox installed, as a dev build has it, and returns the messages LogBox then holds. */
async function logBoxAfter(start: () => void): Promise<string[]> {
  let shown: string[] = [];
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await jest.isolateModulesAsync(async () => {
    require("react-native/Libraries/LogBox/LogBox").default.install();
    start();
    // LogBox appends a log on the next turn.
    await new Promise((resolve) => setImmediate(resolve));
    const data = require("react-native/Libraries/LogBox/Data/LogBoxData");
    data
      .observe(({ logs }: { logs: Logs }) => {
        shown = Array.from(logs, (log) => log.message.content);
      })
      .unsubscribe();
  });
  return shown;
}

const imageBackground = expect.stringContaining("ImageBackground is deprecated");

describe("startup warnings", () => {
  // When this one fails, react-native-css-interop no longer reads ImageBackground: delete `startupWarnings.ts`.
  it("react-native-css-interop warns about ImageBackground on its own", async () => {
    expect(await logBoxAfter(() => require("expo-router/entry"))).toContainEqual(imageBackground);
  });

  it("shows no ImageBackground warning when the app starts from its entry file", async () => {
    expect(await logBoxAfter(() => require("../index"))).toEqual([]);
  });

  it("still shows every other warning, React Native's other deprecations included", async () => {
    const shown = await logBoxAfter(() => {
      require("../index");
      console.warn("A different test warning");
      console.warn("ImageBackground could not load its source");
      Reflect.get(require("react-native"), "InputAccessoryView");
    });
    expect(shown).toEqual([
      "A different test warning",
      "ImageBackground could not load its source",
      expect.stringContaining("InputAccessoryView is deprecated"),
    ]);
  });
});
