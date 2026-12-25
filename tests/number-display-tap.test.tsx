import { fireEvent, render, screen } from "@testing-library/react-native";
import { NumberDisplay } from "../src/components/ui/NumberDisplay";
import { installPhone, selectedByApp } from "./support/focus";

jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => require("./support/focus").focusableTextInput());

const tap = async () => {
  await render(<NumberDisplay size="row" label="Load (kg) set 2" value="62.5" onChangeText={() => undefined} />);
  await fireEvent.press(screen.getByLabelText("Load (kg) set 2"));
};

describe("a tap on a number that is typed into", () => {
  it("selects all of it when it brings the keyboard up, also in a field that already has the focus", async () => {
    installPhone({ keyboardUp: false });
    await tap();
    expect(selectedByApp()).toEqual({ from: 0, to: 4 });
  });

  it("leaves the cursor where it was put while the keyboard is up", async () => {
    installPhone({ keyboardUp: true });
    await tap();
    expect(selectedByApp()).toBeNull();
  });
});
