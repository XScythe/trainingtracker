/**
 * The LogBox toast a dev start shows, read as the text on screen: React Native draws it over every `Modal`.
 * The two presets replace LogBox and Modal with stubs; unmocking, which takes their file paths, brings back the real ones.
 */
jest.unmock("react-native/Libraries/LogBox/LogBox");
jest.unmock("react-native/Libraries/Modal/Modal");

// Stands in for the router, which draws the app: its first screen is drawn with NativeWind's JSX, and that loads
// react-native-css-interop's components. It skips them when NODE_ENV is "test", so this is a dev build's.
jest.mock("expo-router/entry", () => {
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    require("nativewind/jsx-runtime").jsx(require("react-native").View, {});
  } finally {
    process.env.NODE_ENV = nodeEnv;
  }
  return {};
});

let unmount = async () => {};
afterEach(() => unmount());

/** A dev build's start through `start`, with LogBox on, and then a screen its toast shows over. */
async function devStart(start: () => void) {
  jest.resetModules();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  // Required afresh, so that no test sees what another one logged or ignored.
  const { createElement } = require("react");
  const { LogBox, Modal, View } = require("react-native");
  const testing = require("@testing-library/react-native/pure");
  LogBox.install();
  // LogBox starts switched off under Jest.
  LogBox.ignoreAllLogs(false);
  start();
  await testing.render(createElement(Modal, null, createElement(View)));
  unmount = testing.cleanup;
  /** LogBox adds a warning on the turn after it is raised. */
  const settle = () => testing.act(() => new Promise((resolve) => setImmediate(resolve)));
  await settle();
  return { screen: testing.screen, settle };
}

const imageBackground = /ImageBackground is deprecated/;

describe("startup warnings", () => {
  // When this one fails, react-native-css-interop no longer reads ImageBackground: delete `startupWarnings.ts`.
  it("react-native-css-interop warns about ImageBackground on its own", async () => {
    const { screen } = await devStart(() => require("expo-router/entry"));
    expect(screen.getByText(imageBackground)).toBeTruthy();
  });

  it("shows no ImageBackground warning when the app starts from its entry file", async () => {
    const { screen } = await devStart(() => require("../index"));
    // The screen under the toast is empty, so any text at all would be a toast.
    expect(screen.queryByText(/\S/)).toBeNull();
  });

  it.each([
    ["a warning of our own", () => console.warn("A different test warning"), /A different test warning/],
    [
      "another warning that names ImageBackground",
      () => console.warn("ImageBackground could not load its source"),
      /ImageBackground could not load its source/,
    ],
    [
      "a shorter ImageBackground deprecation, in two arguments",
      () => console.warn("ImageBackground is deprecated", "in our own wrapper"),
      /ImageBackground is deprecated in our own wrapper/,
    ],
    [
      "another deprecation worded the same way",
      () => console.warn("OurBackground is deprecated and will be removed in a future release."),
      /OurBackground is deprecated/,
    ],
    [
      "React Native's other deprecations",
      () => Reflect.get(require("react-native"), "InputAccessoryView"),
      /InputAccessoryView is deprecated/,
    ],
  ])("still shows %s", async (_, warn, shown) => {
    const { screen, settle } = await devStart(() => require("../index"));
    warn();
    await settle();
    expect(screen.getByText(shown)).toBeTruthy();
  });
});
