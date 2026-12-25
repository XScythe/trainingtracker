import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Dimensions } from "react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseDemo } from "../src/components/ExerciseDemo";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { textProblems } from "./support/rendered-text";

const show = async (photos: number[]) => {
  const api = createAppDataApi(openTestDatabase(), [], { squat: photos });
  await render(
    <AppDataProvider api={api}>
      <ExerciseDemo exerciseId="squat" />
    </AppDataProvider>,
  );
};
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

const { window, screen: display } = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
const wide = (width: number) => Dimensions.set({ window: { ...window, width }, screen: display });

beforeEach(() => {
  jest.useFakeTimers();
  // The preset's mock keeps what a test before gave it.
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
  wide(320);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  wide(window.width);
});

describe("an Exercise's demo", () => {
  it("says of each photo whether it is the start or the end, as they give way to each other", async () => {
    await show([1, 2]);
    expect(screen.getByText("1 Start")).toBeTruthy();
    expect(screen.queryByText("2 End")).toBeNull();
    await wait(1700);
    expect(screen.getByText("2 End")).toBeTruthy();
    expect(screen.queryByText("1 Start")).toBeNull();
    await wait(1700);
    expect(screen.getByText("1 Start")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("is held by a press and goes on with the next", async () => {
    await show([1, 2]);
    await press("Pause demo");
    await wait(5000);
    expect(screen.getByText("1 Start")).toBeTruthy();
    await press("Play demo");
    await wait(1700);
    expect(screen.getByText("2 End")).toBeTruthy();
  });

  it("holds the photo chosen by its bar", async () => {
    await show([1, 2]);
    await press("Show 2 End");
    await wait(5000);
    expect(screen.getByText("2 End")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show 2 End" })).toBeSelected();
    expect(screen.getByRole("button", { name: "Show 1 Start" })).not.toBeSelected();
    expect(screen.getByRole("button", { name: "Play demo" })).toBeTruthy();
  });

  it("holds the photo swiped to, and leaves a scroll and a tap alone", async () => {
    await show([1, 2]);
    const { onStartShouldSetResponderCapture, onMoveShouldSetResponderCapture } = screen.getByTestId("exercise-demo").props;
    const at = (pageX: number, pageY = 100) => ({ nativeEvent: { pageX, pageY } });
    expect(onStartShouldSetResponderCapture(at(200))).toBe(false);
    expect(onMoveShouldSetResponderCapture(at(210))).toBe(false);
    expect(onMoveShouldSetResponderCapture(at(160, 160))).toBe(false);
    expect(onMoveShouldSetResponderCapture(at(160))).toBe(true);
    await fireEvent(screen.getByTestId("exercise-demo"), "responderRelease", at(120));
    expect(screen.getByText("2 End")).toBeTruthy();
    onStartShouldSetResponderCapture(at(120));
    await fireEvent(screen.getByTestId("exercise-demo"), "responderRelease", at(200));
    expect(screen.getByText("1 Start")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play demo" })).toBeTruthy();
  });

  it("shows both photos and moves neither where the phone removes animations", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    await show([1, 2]);
    await wait(0);
    expect(screen.getByLabelText("Demo, 1 Start")).toBeTruthy();
    expect(screen.getByLabelText("Demo, 2 End")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pause|Play/ })).toBeNull();
    expect(textProblems()).toEqual([]);
  });

  it("shows both side by side where there is room", async () => {
    wide(700);
    await show([1, 2]);
    expect(screen.getByLabelText("Demo, 1 Start")).toBeTruthy();
    expect(screen.getByLabelText("Demo, 2 End")).toBeTruthy();
  });

  it("shows one photo without a label, and nothing without any", async () => {
    await show([1]);
    expect(screen.getByLabelText("Demo")).toBeTruthy();
    expect(screen.queryByText("1 Start")).toBeNull();
    await screen.unmount();
    await show([]);
    expect(screen.queryByTestId("exercise-demo")).toBeNull();
  });

  it("opens the photo shown full screen, holds the demo behind it, and closes", async () => {
    await show([1, 2]);
    await press("Demo full screen");
    expect(screen.getByRole("button", { name: "Full screen demo, 1 Start" })).toBeTruthy();
    await wait(5000);
    expect(screen.getByRole("button", { name: "Play demo" })).toBeTruthy();
    await press("Full screen demo, 1 Start");
    expect(screen.getByRole("button", { name: "Full screen demo, 2 End" })).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Close full screen");
    expect(screen.queryByTestId("demo-full-screen")).toBeNull();
  });

  it("closes the full screen on Android's Back", async () => {
    await show([1, 2]);
    await press("Demo full screen");
    await fireEvent(screen.getByTestId("demo-full-screen"), "requestClose");
    expect(screen.queryByTestId("demo-full-screen")).toBeNull();
  });

  it("opens the photo that was pressed where both stand side by side", async () => {
    wide(700);
    await show([1, 2]);
    await press("Demo, 2 End");
    expect(screen.getByRole("button", { name: "Full screen demo, 2 End" })).toBeTruthy();
  });

  it("goes to the other photo by a swipe, across the photo when it is turned on its side", async () => {
    await show([1, 2]);
    await press("Demo full screen");
    await fireEvent(screen.getByTestId("demo-room"), "layout", { nativeEvent: { layout: { width: 320, height: 540 } } });
    const at = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY } });
    const swipe = async (from: ReturnType<typeof at>, to: ReturnType<typeof at>) => {
      const photo = screen.getByTestId("demo-photo");
      photo.props.onStartShouldSetResponderCapture(from);
      expect(photo.props.onMoveShouldSetResponderCapture(to)).toBe(true);
      await fireEvent(photo, "responderRelease", to);
    };
    await swipe(at(200, 100), at(120, 100));
    expect(screen.getByRole("button", { name: "Full screen demo, 2 End" })).toBeTruthy();
    await press("Turn photo on its side");
    expect(screen.getByTestId("demo-photo")).toHaveStyle({ width: 480, height: 320 });
    await swipe(at(100, 120), at(100, 200));
    expect(screen.getByRole("button", { name: "Full screen demo, 1 Start" })).toBeTruthy();
    await press("Turn photo upright");
    expect(screen.getByTestId("demo-photo")).toHaveStyle({ width: 320 });
  });

  it("opens a single photo full screen, with nothing to go to", async () => {
    await show([1]);
    await press("Demo");
    expect(screen.getByLabelText("Full screen demo")).toBeTruthy();
    expect(screen.queryByText("1 Start")).toBeNull();
  });
});
