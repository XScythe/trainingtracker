import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { Button } from "../src/components/ui/Button";

jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: "light" } }));

beforeEach(() => jest.clearAllMocks());

describe("Button", () => {
  it.each(["primary", "secondary", "danger"] as const)("presses as a %s button", async (variant) => {
    const onPress = jest.fn();
    await render(<Button variant={variant} label="Record set" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("button", { name: "Record set" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("names what it acts on", async () => {
    await render(<Button label="Discard" name="Upper A" onPress={() => {}} />);
    expect(screen.getByRole("button", { name: "Discard Upper A" })).toHaveTextContent("Discard");
  });

  it("does nothing while disabled", async () => {
    const onPress = jest.fn();
    await render(<Button variant="primary" label="Save" disabled onPress={onPress} />);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it("is at least a 48 dp touch target", async () => {
    await render(<Button label="Save" onPress={() => {}} />);
    expect(screen.getByRole("button", { name: "Save" })).toHaveStyle({ minHeight: 48 });
  });

  it("gives a light haptic impact on a primary action", async () => {
    await render(<Button variant="primary" label="Record set" onPress={() => {}} />);
    await fireEvent.press(screen.getByRole("button", { name: "Record set" }));
    expect(Haptics.impactAsync).toHaveBeenCalledWith("light");
  });

  it.each(["secondary", "danger"] as const)("gives no haptic as a %s button", async (variant) => {
    await render(<Button variant={variant} label="Keep" onPress={() => {}} />);
    await fireEvent.press(screen.getByRole("button", { name: "Keep" }));
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it("still acts on a phone without haptics", async () => {
    jest.mocked(Haptics.impactAsync).mockRejectedValueOnce(new Error("unavailable"));
    const onPress = jest.fn();
    await render(<Button variant="primary" label="Record set" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("button", { name: "Record set" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("keeps its name when it shows an icon", async () => {
    await render(<Button label="Add" icon="plus" onPress={() => {}} />);
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
  });

  it("is a link that hands the press event on, for a navigation link to wrap", async () => {
    const onPress = jest.fn();
    await render(<Button role="link" label="Edit" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("link", { name: "Edit" }), { nativeEvent: { locationX: 7 } });
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ nativeEvent: expect.objectContaining({ locationX: 7 }) }));
  });
});
