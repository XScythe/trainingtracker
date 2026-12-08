import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Text } from "react-native";
import { NumberField } from "../src/components/ui/NumberField";

type Bounds = { min?: number; max?: number; step?: number; integer?: boolean };

/** The field as a screen holds it, showing the value the screen has. */
function Held({ start, min = 0, max = 100, step = 1, integer, name }: Bounds & { start: number | null; name?: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <NumberField label="Reps" name={name} value={value} onChange={setValue} min={min} max={max} step={step} integer={integer} />
      <Text testID="held">{String(value)}</Text>
    </>
  );
}

const held = () => screen.getByTestId("held");
const input = () => screen.getByLabelText("Reps");
const plus = () => screen.getByRole("button", { name: "Increase Reps" });
const minus = () => screen.getByRole("button", { name: "Decrease Reps" });

describe("NumberField", () => {
  it("steps up and down", async () => {
    await render(<Held start={8} />);
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("9");
    await fireEvent.press(minus());
    await fireEvent.press(minus());
    expect(held()).toHaveTextContent("7");
    expect(input()).toHaveDisplayValue("7");
  });

  it("steps by its step without floating point residue", async () => {
    await render(<Held start={0.2} step={0.1} />);
    await fireEvent.press(plus());
    expect(input()).toHaveDisplayValue("0.3");
  });

  it("clamps at the maximum and disables +", async () => {
    await render(<Held start={99} max={100} step={5} />);
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("100");
    expect(plus()).toBeDisabled();
    expect(minus()).toBeEnabled();
  });

  it("clamps at the minimum and disables -", async () => {
    await render(<Held start={2} min={1} step={5} />);
    await fireEvent.press(minus());
    expect(held()).toHaveTextContent("1");
    expect(minus()).toBeDisabled();
    await fireEvent.press(minus());
    expect(held()).toHaveTextContent("1");
  });

  it("starts an empty field at the minimum", async () => {
    await render(<Held start={null} min={5} />);
    expect(input()).toHaveDisplayValue("");
    await fireEvent.press(plus());
    expect(held()).toHaveTextContent("5");
  });

  it("takes typing, with a decimal point or comma", async () => {
    await render(<Held start={null} />);
    await fireEvent.changeText(input(), "62,5");
    expect(held()).toHaveTextContent("62.5");
    expect(input()).toHaveDisplayValue("62,5");
    await fireEvent.changeText(input(), "7.");
    expect(held()).toHaveTextContent("7");
    expect(input()).toHaveDisplayValue("7.");
  });

  it("never gives the screen a value outside its bounds, and shows the clamped one on leaving", async () => {
    await render(<Held start={null} min={5} max={30} />);
    await fireEvent.changeText(input(), "1");
    expect(held()).toHaveTextContent("5");
    // Still typing "12": the first digit is left on screen.
    expect(input()).toHaveDisplayValue("1");
    await fireEvent.changeText(input(), "120");
    expect(held()).toHaveTextContent("30");
    await fireEvent(input(), "blur");
    expect(input()).toHaveDisplayValue("30");
  });

  it("empties, and ignores what is not a number", async () => {
    await render(<Held start={8} />);
    await fireEvent.changeText(input(), "8x");
    expect(held()).toHaveTextContent("8");
    await fireEvent(input(), "blur");
    expect(input()).toHaveDisplayValue("8");
    await fireEvent.changeText(input(), "");
    expect(held()).toHaveTextContent("null");
  });

  it("drops what was typed when a stepper changes the value", async () => {
    await render(<Held start={8} />);
    await fireEvent.changeText(input(), "10.");
    await fireEvent.press(plus());
    expect(input()).toHaveDisplayValue("11");
  });

  it("keeps a whole number whole", async () => {
    await render(<Held start={null} integer />);
    expect(input().props.keyboardType).toBe("number-pad");
    await fireEvent.changeText(input(), "8.6");
    expect(held()).toHaveTextContent("9");
  });

  it("names what it is for", async () => {
    await render(<Held start={8} name="Back Squat" />);
    expect(screen.getByLabelText("Reps Back Squat")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Increase Reps Back Squat" })).toBeTruthy();
  });

  it("has 48 dp steppers", async () => {
    await render(<Held start={8} />);
    for (const stepper of [plus(), minus()]) expect(stepper).toHaveStyle({ minHeight: 48, minWidth: 48 });
  });
});
