import { fireEvent, render, screen } from "@testing-library/react-native";
import { Keyboard } from "react-native";
import { HeaderMenu } from "../src/components/ui/HeaderMenu";

describe("the header menu", () => {
  // Android gives a focused field the keyboard again when the menu's window closes.
  it("puts the keyboard away as it opens, and not again as an item is chosen", async () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss");
    const onPress = jest.fn();
    await render(<HeaderMenu items={[{ label: "Report a bug", onPress }]} />);
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText("Report a bug"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });
});
