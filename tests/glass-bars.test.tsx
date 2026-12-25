import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Animated, DeviceEventEmitter, Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Button } from "../src/components/ui/Button";
import { barsGone, showBars } from "../src/components/ui/bars";
import { Screen } from "../src/components/ui/Screen";
import { ScreenFrame } from "../src/components/ui/ScreenFrame";
import { TabBar } from "../src/components/ui/TabBar";

// The header and the tab bar leave as a screen is read on, and come back as it is gone back in.

jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));

const metrics = { frame: { x: 0, y: 0, width: 320, height: 640 }, insets: { top: 24, right: 0, bottom: 16, left: 0 } };
const slid = jest.spyOn(Animated, "timing");
/** Where the bars were last sent: true for away. */
const away = () => slid.mock.calls.findLast(([value]) => value === barsGone)?.[1].toValue === 1;

const setup = async (onBack: (() => void) | null = null) => {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ScreenFrame title="Insights" onBack={onBack}>
        <Screen footer={<Button variant="primary" label="Save" onPress={() => {}} />}>
          <Text>content</Text>
        </Screen>
      </ScreenFrame>
    </SafeAreaProvider>,
  );
};
const scrollTo = (y: number, height = 2000) =>
  fireEvent.scroll(screen.getByTestId("screen-body"), {
    nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 320, height }, layoutMeasurement: { width: 320, height: 640 } },
  });

beforeEach(() => {
  showBars();
  slid.mockClear();
});

describe("the bars over a screen", () => {
  it("leave as it is scrolled down, and are back with the first scroll up", async () => {
    await setup();
    await scrollTo(10);
    expect(away()).toBe(false);
    await scrollTo(80);
    expect(away()).toBe(true);
    await scrollTo(400);
    await scrollTo(395);
    // A finger settling.
    expect(away()).toBe(true);
    await scrollTo(370);
    expect(away()).toBe(false);
  });

  it("stay while typing, when the screen leaves them their room", async () => {
    await setup();
    await scrollTo(400);
    await act(async () => DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { height: 300 } }));
    expect(away()).toBe(false);
    await scrollTo(800);
    expect(away()).toBe(false);
    await act(async () => DeviceEventEmitter.emit("keyboardDidHide", {}));
  });

  it("are there at the top and at the end, where there is nothing left to read on to", async () => {
    await setup();
    await scrollTo(400);
    expect(away()).toBe(true);
    await scrollTo(1360);
    expect(away()).toBe(false);
  });

  it("stay on a screen with hardly anything to scroll", async () => {
    await setup();
    await scrollTo(60, 700);
    expect(away()).toBe(false);
  });

  it("stay for a screen reader", async () => {
    const reads = jest.spyOn(AccessibilityInfo, "isScreenReaderEnabled").mockResolvedValue(true);
    const bar = { state: { index: 0, routes: [] }, emitter: {}, navigateToTab: () => {}, tabs: {}, onCovered: () => {} };
    await setup();
    const shown = await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <TabBar {...(bar as unknown as Parameters<typeof TabBar>[0])} />
        <Screen>
          <Text>read aloud</Text>
        </Screen>
      </SafeAreaProvider>,
    );
    await act(async () => {});
    await scrollTo(400);
    expect(away()).toBe(false);
    reads.mockResolvedValue(false);
    await shown.unmount();
  });

  it("name the screen, and lead back from one that was opened from another", async () => {
    const onBack = jest.fn();
    await setup(onBack);
    expect(screen.getByRole("header", { name: "Insights" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });
});
