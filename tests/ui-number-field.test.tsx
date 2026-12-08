import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Text } from "react-native";
import { NumberField } from "../src/components/ui/NumberField";

type Bounds = { min?: number; max?: number; step?: number; integer?: boolean };

/** The field as a screen holds it, showing the text the screen has. */
function Held({ start, min = 0, max = 100, step = 1, integer, name }: Bounds & { start: string; name?: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <NumberField label="Reps" name={name} value={value} onChange={setValue} min={min} max={max} step={step} integer={integer} />
      <Text testID="held">{value}</Text>
    </>
  );
}

const held = () => screen.getByTestId("held");
const input = () => screen.getByLabelText("Reps");
const plus = () => screen.getByRole("button", { name: "Increase Reps" });
const minus = () => screen.getByRole("button", { name: "Decrease Reps" });

describe("NumberField", () => {
  it("steps up and down", async () => {
    await render(<Held start="8" />);
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("9", { exact: true });
    await fireEvent.press(minus());
    await fireEvent.press(minus());
    expect(held()).toHaveTextContent("7", { exact: true });
    expect(input()).toHaveDisplayValue("7");
  });

  it("steps by its step without floating point residue, keeping the decimals there are", async () => {
    await render(<Held start="0.2" step={0.1} />);
    await fireEvent.press(plus());
    expect(input()).toHaveDisplayValue("0.3");
    await fireEvent.changeText(input(), "0,0225");
    await fireEvent.press(plus());
    expect(input()).toHaveDisplayValue("0.1225");
  });

  it("clamps at the maximum and disables +", async () => {
    await render(<Held start="99" max={100} step={5} />);
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("100", { exact: true });
    expect(plus()).toBeDisabled();
    expect(minus()).toBeEnabled();
  });

  it("clamps at the minimum and disables -", async () => {
    await render(<Held start="2" min={1} step={5} />);
    await fireEvent.press(minus());
    expect(held()).toHaveTextContent("1", { exact: true });
    expect(minus()).toBeDisabled();
    expect(plus()).toBeEnabled();
  });

  it.each([plus, minus])("starts an empty field at the minimum", async (stepper) => {
    await render(<Held start="" min={5} />);
    expect(input()).toHaveDisplayValue("");
    await fireEvent.press(stepper());
    expect(held()).toHaveTextContent("5", { exact: true });
  });

  it.each(["", "62,5", "7.", "-1", "2.5000001", "120", "1", "8x", "-", "1e3", "007"])(
    "gives the screen %j as typed, outside the bounds or not, and leaves it on leaving",
    async (text) => {
      await render(<Held start="9" min={5} max={30} integer />);
      await fireEvent.changeText(input(), text);
      await fireEvent(input(), "blur");
      expect(held()).toHaveTextContent(text, { exact: true });
      expect(input()).toHaveDisplayValue(text);
    },
  );

  it.each(["8x", "-", "1.2.3", "Infinity"])("turns both steppers off while it holds %j, which is not a number", async (text) => {
    await render(<Held start={text} />);
    expect(plus()).toBeDisabled();
    expect(minus()).toBeDisabled();
  });

  it("brings a typed number outside the bounds back inside with the one stepper left on", async () => {
    await render(<Held start="-4" min={0} max={30} />);
    expect(minus()).toBeDisabled();
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("0", { exact: true });
    await fireEvent.changeText(input(), "120");
    expect(plus()).toBeDisabled();
    await fireEvent.press(minus());
    expect(held()).toHaveTextContent("30", { exact: true });
  });

  it("steps from what was typed, with a decimal point or comma", async () => {
    await render(<Held start="8" />);
    await fireEvent.changeText(input(), "10.");
    await fireEvent.press(plus());
    expect(input()).toHaveDisplayValue("11");
    await fireEvent.changeText(input(), "62,5");
    await fireEvent.press(minus());
    expect(input()).toHaveDisplayValue("61.5");
  });

  it("steps a whole number to a whole number", async () => {
    await render(<Held start="8.6" integer />);
    expect(input().props.keyboardType).toBe("number-pad");
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("10", { exact: true });
  });

  it("names what it is for", async () => {
    await render(<Held start="8" name="Back Squat" />);
    expect(screen.getByLabelText("Reps Back Squat")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Increase Reps Back Squat" })).toBeTruthy();
  });

  it("has 48 dp steppers", async () => {
    await render(<Held start="8" />);
    for (const stepper of [plus(), minus()]) expect(stepper).toHaveStyle({ minHeight: 48, minWidth: 48 });
  });
});
