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

/**
 * Whether Android keeps a drag that starts on this text field, so that the ScrollView around it never scrolls. React
 * Native's ReactEditText keeps it while the field can scroll, and TextView measures a single-line field whose text is not
 * left-aligned against a layout 1 MiB wide, so such a field always can. A multiline field wraps to its own width. Jest has
 * no native view: the journey on the emulator is what runs the real one (`program-builder.yaml`, run 50584467131).
 */
const keepsDrag = (field: { props: { multiline?: boolean; className?: string } }) =>
  !field.props.multiline && /(^| )text-(center|right)( |$)/.test(field.props.className ?? "");

describe("NumberField", () => {
  it.each([
    [undefined, "rounded-full"],
    ["card", "rounded-card"],
  ] as const)("draws both steppers %s as %s", async (shape, drawn) => {
    await render(<NumberField shape={shape} label="Reps" value="8" onChange={() => {}} min={0} max={100} />);
    for (const stepper of [plus(), minus()]) {
      expect(stepper.props.className.split(" ").filter((name: string) => name.startsWith("rounded"))).toEqual([drawn]);
    }
  });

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

  it.each([
    ["a whole number", { integer: true }, "number-pad"],
    ["a decimal", { integer: false }, "decimal-pad"],
    ["a field with the keyboard open on arrival", { autoFocus: true, onSubmit: () => {} }, "decimal-pad"],
  ])("leaves a drag that starts on %s to the screen around it, to scroll", async (_, props, keyboard) => {
    await render(<NumberField label="Reps" value="8" onChange={() => {}} min={0} max={100} {...props} />);
    expect(keepsDrag(input())).toBe(false);
    expect(input().props.keyboardType).toBe(keyboard);
  });

  it("submits with the keyboard's done key, which types no new line", async () => {
    const onSubmit = jest.fn();
    await render(<NumberField label="Reps" value="8" onChange={() => {}} min={0} max={100} onSubmit={onSubmit} />);
    expect(input().props.submitBehavior).toBe("blurAndSubmit");
    await fireEvent(input(), "submitEditing");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("has 48 dp steppers", async () => {
    await render(<Held start="8" />);
    for (const stepper of [plus(), minus()]) expect(stepper).toHaveStyle({ minHeight: 48, minWidth: 48 });
  });
});

/**
 * The field as Android's ReactEditText takes keys (React Native 0.88). Focusing with `selectTextOnFocus` set selects the
 * text, and the first layout while focused after the prop is set selects it again (ReactEditText.onLayout). A key typed
 * over a selection replaces it. Jest has no native view, so the journey on the emulator is what runs the real one.
 */
async function onAndroid() {
  let prop = Boolean(input().props.selectTextOnFocus);
  let armed = prop;
  let focused = false;
  let selected = false;
  const readProp = () => {
    const next = Boolean(input().props.selectTextOnFocus);
    if (next !== prop) armed = next;
    prop = next;
  };
  return {
    async focus() {
      focused = true;
      selected = prop;
      await fireEvent(input(), "focus");
      readProp();
    },
    async leave() {
      focused = false;
      selected = false;
      await fireEvent(input(), "blur");
      readProp();
    },
    layOut() {
      if (!armed || !focused) return;
      selected = true;
      armed = false;
    },
    /** Types key by key; the field is laid out again after each key numbered in `layOutAfter`. */
    async type(keys: string, layOutAfter: number[] = []) {
      for (const [i, key] of keys.split("").entries()) {
        const before = selected ? "" : String(input().props.value);
        selected = false;
        await fireEvent.changeText(input(), before + key);
        readProp();
        if (layOutAfter.includes(i)) this.layOut();
      }
    },
  };
}

describe("NumberField typed into on Android", () => {
  // The field's height changes with its first character, which lays it out again.
  it.each([
    ["80.4", [0]],
    ["62,5", [0]],
    ["102.5", [2]],
    ["80.4", [0, 1, 2, 3]],
  ])("keeps every key of %s when laid out again after keys %j", async (keys, layOutAfter) => {
    await render(<Held start="" max={1000} />);
    const field = await onAndroid();
    await field.focus();
    await field.type(keys, layOutAfter);
    expect(input()).toHaveDisplayValue(keys);
    expect(held()).toHaveTextContent(keys, { exact: true });
  });

  it("keeps every digit of a whole number", async () => {
    await render(<Held start="" integer />);
    const field = await onAndroid();
    await field.focus();
    await field.type("12", [0]);
    expect(held()).toHaveTextContent("12", { exact: true });
  });

  it("replaces the value there on focus, and keeps what is typed after it", async () => {
    await render(<Held start="60" />);
    const field = await onAndroid();
    await field.focus();
    await field.type("72", [0]);
    expect(held()).toHaveTextContent("72", { exact: true });
  });

  it("does so again each time the field is returned to", async () => {
    await render(<Held start="" />);
    const field = await onAndroid();
    await field.focus();
    await field.type("60", [0]);
    await field.leave();
    field.layOut();
    await field.focus();
    await field.type("85", [0, 1]);
    expect(held()).toHaveTextContent("85", { exact: true });
  });
});
