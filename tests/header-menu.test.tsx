import { act, fireEvent, render, screen } from "@testing-library/react-native";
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

  it("opens once what comes before it is done, also when that fails", async () => {
    let settle = { done: () => {}, fail: () => {} };
    const before = () => new Promise<void>((done, fail) => (settle = { done, fail: () => fail(new Error("no")) }));
    await render(<HeaderMenu before={before} items={[{ label: "Report", onPress: () => {} }]} />);
    for (const how of ["done", "fail"] as const) {
      await fireEvent.press(screen.getByRole("button", { name: "More options" }));
      expect(screen.queryByText("Report")).toBeNull();
      await act(async () => settle[how]());
      await fireEvent.press(screen.getByText("Report"));
      expect(screen.queryByText("Report")).toBeNull();
    }
  });
});
