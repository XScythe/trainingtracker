import { fireEvent, render, screen } from "@testing-library/react-native";
import { createRef, type ComponentRef } from "react";
import { TextInput } from "react-native";
import { HeaderMenu } from "../src/components/ui/HeaderMenu";
import { focusedField, installPhone, keyboardIsUp, tapField } from "./support/focus";

jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => require("./support/focus").focusableTextInput());

describe("the header menu", () => {
  // Android gives a focused field the keyboard again when the menu's window closes.
  it("puts the keyboard away as it opens, and leaves it to the item chosen", async () => {
    installPhone();
    const notes = createRef<ComponentRef<typeof TextInput>>();
    await render(
      <>
        <TextInput ref={notes} accessibilityLabel="Notes" />
        <HeaderMenu items={[{ label: "Edit notes", onPress: () => notes.current?.focus() }]} />
      </>,
    );
    await tapField("Notes");
    await fireEvent.press(screen.getByRole("button", { name: "More options" }));
    expect(keyboardIsUp()).toBe(false);
    expect(focusedField()).toBeNull();
    await fireEvent.press(screen.getByText("Edit notes"));
    expect(focusedField()).toBe("Notes");
    expect(keyboardIsUp()).toBe(true);
    jest.restoreAllMocks();
  });
});
