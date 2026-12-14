import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { useState } from "react";
import { Text } from "react-native";
import { Button } from "../src/components/ui/Button";
import { Card } from "../src/components/ui/Card";
import { Chip } from "../src/components/ui/Chip";
import { EmptyState } from "../src/components/ui/EmptyState";
import { ListRow } from "../src/components/ui/ListRow";
import { NumberDisplay } from "../src/components/ui/NumberDisplay";
import { Screen } from "../src/components/ui/Screen";
import { SectionHeader } from "../src/components/ui/SectionHeader";
import { SwitchRow } from "../src/components/ui/SwitchRow";
import { TextField } from "../src/components/ui/TextField";
import { typeWithKeyboardOpen } from "./support/keyboard";

jest.mock("react-native/Libraries/Components/ScrollView/ScrollView", () =>
  jest.requireActual("./support/keyboard").keyboardAwareScrollViewModule(),
);
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: "light" } }));

describe("Screen", () => {
  it("keeps the footer outside what scrolls", async () => {
    await render(
      <Screen footer={<Button variant="primary" label="Start Session" onPress={() => {}} />}>
        <Text>Upper A</Text>
      </Screen>,
    );
    const body = screen.getByTestId("screen-body");
    expect(within(body).getByText("Upper A")).toBeTruthy();
    expect(within(body).queryByRole("button", { name: "Start Session" })).toBeNull();
    expect(within(screen.getByTestId("screen-footer")).getByRole("button", { name: "Start Session" })).toBeTruthy();
  });

  it.each([true, false])("presses a button while the keyboard is open (scroll: %s)", async (scroll) => {
    const onPress = jest.fn();
    await render(
      <Screen scroll={scroll}>
        <TextField label="Name" value="" onChangeText={() => {}} />
        <Button label="Save" onPress={onPress} />
      </Screen>,
    );
    await typeWithKeyboardOpen(screen.getByLabelText("Name"), "Push");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("has no footer unless given one", async () => {
    await render(<Screen>{null}</Screen>);
    expect(screen.queryByTestId("screen-footer")).toBeNull();
  });
});

describe("Card", () => {
  it("shows what it groups", async () => {
    await render(
      <Card testID="card">
        <Text>Next Up</Text>
        <Text>Upper A</Text>
      </Card>,
    );
    expect(screen.getByTestId("card")).toHaveTextContent("Next UpUpper A");
  });
});

describe("NumberDisplay", () => {
  it("shows the number with its label and unit, in tabular figures", async () => {
    await render(<NumberDisplay label="Load" value="100" unit="kg" />);
    expect(screen.getByLabelText("Load 100 kg")).toHaveTextContent(/Load.*100.*kg/);
    expect(screen.getByText("100")).toHaveStyle({ fontVariant: ["tabular-nums"] });
  });

  it("is typed straight into, named by its label and what it is for", async () => {
    function Held() {
      const [value, setValue] = useState("8");
      return <NumberDisplay label="Reps" name="Bench Press" value={value} onChangeText={setValue} />;
    }
    await render(<Held />);
    const input = screen.getByLabelText("Reps Bench Press");
    await fireEvent.changeText(input, "12");
    expect(input).toHaveDisplayValue("12");
    expect(input).toHaveStyle({ minHeight: 48, fontVariant: ["tabular-nums"] });
  });

  // A pre-filled load or rep count is replaced by what is typed, not typed into. Android selects again at the first layout
  // while focused, so selecting stops once focus is reported and starts again when the field is left.
  it("selects what is there when focused, only until focus is reported", async () => {
    await render(<NumberDisplay label="Load (kg)" value="60" onChangeText={() => {}} />);
    const input = screen.getByLabelText("Load (kg)");
    expect(input.props.selectTextOnFocus).toBe(true);
    await fireEvent(input, "focus");
    expect(screen.getByLabelText("Load (kg)").props.selectTextOnFocus).toBe(false);
    await fireEvent(screen.getByLabelText("Load (kg)"), "blur");
    expect(screen.getByLabelText("Load (kg)").props.selectTextOnFocus).toBe(true);
  });

  it.each(["center", "end"] as const)("leaves the naming to what surrounds it when it has no label, aligned %s", async (align) => {
    await render(<NumberDisplay value="100" unit="kg" size="title" align={align} />);
    expect(screen.queryByLabelText(/100/)).toBeNull();
    expect(screen.getByText("100")).toHaveStyle({ fontVariant: ["tabular-nums"] });
    expect(screen.getByText("kg")).toBeTruthy();
  });

  it("reads without a unit", async () => {
    await render(<NumberDisplay label="Reps" value="8" size="title" highlight />);
    expect(screen.getByLabelText("Reps 8")).toBeTruthy();
  });
});

describe("TextField", () => {
  function Held() {
    const [value, setValue] = useState("");
    return <TextField label="Program name" value={value} onChangeText={setValue} />;
  }

  it("takes text under its label", async () => {
    await render(<Held />);
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Push Pull");
    expect(screen.getByLabelText("Program name")).toHaveDisplayValue("Push Pull");
  });

  it("shows an error below it", async () => {
    await render(<TextField label="Name" value="" onChangeText={() => {}} error="Give it a name." />);
    expect(screen.getByText("Give it a name.")).toBeTruthy();
  });

  it("is at least a 48 dp touch target and can be read-only", async () => {
    await render(<TextField label="Name" value="Upper A" editable={false} onChangeText={() => {}} />);
    expect(screen.getByLabelText("Name")).toHaveStyle({ minHeight: 48 });
    expect(screen.getByLabelText("Name")).toBeDisabled();
  });
});

describe("ListRow", () => {
  it("is one button, found by its title", async () => {
    const onPress = jest.fn();
    await render(<ListRow icon="dumbbell" title="Back Squat" subtitle="Barbell" onPress={onPress} />);
    // The name is the title alone, the subtitle a hint: icon glyphs are in neither.
    const row = screen.getByRole("button", { name: "Back Squat" });
    expect(screen.getByHintText("Barbell")).toBe(row);
    expect(row).toHaveTextContent(/Back Squat.*Barbell/);
    expect(row).toHaveStyle({ minHeight: 48 });
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disabled", async () => {
    const onPress = jest.fn();
    await render(<ListRow title="Back Squat" name="Upper A" disabled onPress={onPress} />);
    const row = screen.getByRole("button", { name: "Back Squat Upper A" });
    expect(row).toBeDisabled();
    await fireEvent.press(row);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("is a radio button, checked or not, when it is one of several to choose", async () => {
    await render(
      <>
        <ListRow title="Hammer Curls" selected onPress={() => {}} />
        <ListRow title="Cable Curl" selected={false} onPress={() => {}} />
      </>,
    );
    expect(screen.getByRole("radio", { name: "Hammer Curls" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Cable Curl" })).not.toBeChecked();
  });

  it("is not a button without an action, and shows its trailing content", async () => {
    await render(<ListRow title="Set 1" trailing={<Text>100 kg</Text>} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("100 kg")).toBeTruthy();
  });
});

describe("ListRow as a link", () => {
  it("is a link named by the screen, found by its test id, that presses", async () => {
    const onPress = jest.fn();
    await render(<ListRow role="link" accessibilityLabel="Alternative Hack Squat" testID="row" title="Hack Squat" onPress={onPress} />);
    expect(screen.getByRole("link", { name: "Alternative Hack Squat" })).toHaveTextContent(/Hack Squat/);
    await fireEvent.press(screen.getByRole("link", { name: "Alternative Hack Squat" }));
    await fireEvent.press(screen.getByTestId("row"));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("is a link before whatever wraps it gives it a press", async () => {
    await render(<ListRow role="link" title="Hack Squat" />);
    expect(screen.getByRole("link", { name: "Hack Squat" })).toBeTruthy();
  });
});

// That a touch on the drawn switch itself reaches the row is for the emulator: `.maestro/keyboard-footer.yaml`.
describe("SwitchRow", () => {
  function Held() {
    const [on, setOn] = useState(false);
    return <SwitchRow label="Unilateral (logged per side)" accessibilityLabel="Unilateral" value={on} onValueChange={setOn} />;
  }

  it("shows its label and turns on", async () => {
    await render(<Held />);
    expect(screen.getByText("Unilateral (logged per side)")).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "Unilateral" });
    expect(toggle).not.toBeChecked();
    await fireEvent.press(toggle);
    expect(screen.getByRole("switch", { name: "Unilateral" })).toBeChecked();
  });

  it("is one switch, the whole 48 dp row: its label toggles it, there and back", async () => {
    await render(<Held />);
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.getByRole("switch")).toHaveStyle({ minHeight: 48 });
    await fireEvent.press(screen.getByText("Unilateral (logged per side)"));
    expect(screen.getByRole("switch")).toBeChecked();
    await fireEvent.press(screen.getByRole("switch"));
    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  it("is named by its label unless told otherwise", async () => {
    await render(<SwitchRow label="Show Excluded Exercises" value onValueChange={() => {}} />);
    expect(screen.getByRole("switch", { name: "Show Excluded Exercises" })).toBeChecked();
  });
});

describe("Chip", () => {
  function Held() {
    const [type, setType] = useState("working");
    return (
      <>
        {["warm-up", "working"].map((option) => (
          <Chip key={option} label={option} name="Back Squat" selected={type === option} onPress={() => setType(option)} />
        ))}
      </>
    );
  }

  it("selects one of several", async () => {
    await render(<Held />);
    expect(screen.getByRole("radio", { name: "working Back Squat" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "warm-up Back Squat" }));
    expect(screen.getByRole("radio", { name: "warm-up Back Squat" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "working Back Squat" })).not.toBeChecked();
  });

  it("works as a checkbox filter, a 48 dp touch target", async () => {
    const onPress = jest.fn();
    await render(<Chip role="checkbox" label="Barbell" selected={false} onPress={onPress} />);
    const chip = screen.getByRole("checkbox", { name: "Barbell" });
    expect(chip).toHaveStyle({ minHeight: 48 });
    await fireEvent.press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("takes a whole accessible name from the screen", async () => {
    await render(<Chip role="checkbox" label="barbell" accessibilityLabel="Equipment barbell" selected onPress={() => {}} />);
    expect(screen.getByRole("checkbox", { name: "Equipment barbell" })).toHaveTextContent("barbell");
  });

  it("does nothing while disabled", async () => {
    const onPress = jest.fn();
    await render(<Chip label="Barbell" selected={false} disabled onPress={onPress} />);
    const chip = screen.getByRole("radio", { name: "Barbell" });
    expect(chip).toBeDisabled();
    await fireEvent.press(chip);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe("SectionHeader", () => {
  it("is a heading also when centered, as the title of an onboarding step is", async () => {
    await render(<SectionHeader variant="title" align="center" title="What is your Goal Profile?" />);
    expect(screen.getByRole("header", { name: "What is your Goal Profile?" }).props.className).toMatch(/\btext-center\b/);
  });

  it("is not centered unless asked to be", async () => {
    await render(<SectionHeader title="Units" />);
    expect(screen.getByRole("header", { name: "Units" }).props.className).not.toMatch(/\btext-center\b/);
  });

  it("is a heading with an optional action", async () => {
    const onPress = jest.fn();
    await render(<SectionHeader title="Workout Templates" action={<Button label="Add" onPress={onPress} />} />);
    expect(screen.getByRole("header", { name: "Workout Templates" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("is title size as a screen's title, heading size for a section or card", async () => {
    await render(
      <>
        <SectionHeader variant="title" title="Upper A" />
        <SectionHeader title="Cardio Logs" />
      </>,
    );
    expect(screen.getByText("Upper A").props.className).toContain("text-title");
    expect(screen.getByText("Cardio Logs").props.className).toContain("text-heading");
  });
});

describe("SectionHeader's title", () => {
  it("can be found by a test id, apart from its action", async () => {
    await render(<SectionHeader testID="name" title="Upper A" action={<Button label="Exercises" onPress={() => {}} />} />);
    expect(screen.getByTestId("name")).toHaveTextContent("Upper A", { exact: true });
  });
});

describe("EmptyState", () => {
  it("says what is missing and offers the action that fixes it", async () => {
    const onPress = jest.fn();
    await render(
      <EmptyState
        icon="calendar-blank"
        title="No Programs yet"
        message="Create one to get started."
        action={<Button label="New Program" onPress={onPress} />}
      />,
    );
    expect(screen.getByText("No Programs yet")).toBeTruthy();
    expect(screen.getByText("Create one to get started.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "New Program" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("SwitchRow", () => {
  it("turns on and off under its label", async () => {
    const onValueChange = jest.fn();
    await render(<SwitchRow label="Also update the Workout Template" value={false} onValueChange={onValueChange} />);
    await fireEvent.press(screen.getByRole("switch", { name: "Also update the Workout Template" }));
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it("is switched by pressing anywhere on its row, a full touch target", async () => {
    const onValueChange = jest.fn();
    await render(<SwitchRow label="Show Excluded Exercises" value onValueChange={onValueChange} />);
    const row = screen.getByRole("switch", { name: "Show Excluded Exercises" });
    expect(row).toBeChecked();
    expect(row).toHaveStyle({ minHeight: 48 });
    await fireEvent.press(screen.getByText("Show Excluded Exercises"));
    expect(onValueChange).toHaveBeenCalledWith(false);
  });
});

describe("ListRow named by more than it shows", () => {
  it("takes the name it is given", async () => {
    await render(<ListRow testID="row" title="Fly" accessibilityLabel="Swap to Fly" onPress={() => {}} />);
    expect(screen.getByRole("button", { name: "Swap to Fly" })).toHaveTextContent(/Fly/);
  });
});
