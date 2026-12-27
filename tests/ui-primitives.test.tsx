import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { useState } from "react";
import { DeviceEventEmitter, Keyboard, Text, TextInput, View } from "react-native";
import { BottomSheet } from "../src/components/ui/BottomSheet";
import { Button } from "../src/components/ui/Button";
import { Card } from "../src/components/ui/Card";
import { Chip } from "../src/components/ui/Chip";
import { ChipRow } from "../src/components/ui/ChipRow";
import { EmptyState } from "../src/components/ui/EmptyState";
import { ItemMenu } from "../src/components/ui/ItemMenu";
import { ListRow } from "../src/components/ui/ListRow";
import { ReorderList } from "../src/components/ui/ReorderList";
import { Snackbar } from "../src/components/ui/Snackbar";
import { NumberDisplay } from "../src/components/ui/NumberDisplay";
import { RoundButton } from "../src/components/ui/RoundButton";
import { Screen } from "../src/components/ui/Screen";
import { SearchField } from "../src/components/ui/SearchField";
import { SectionHeader } from "../src/components/ui/SectionHeader";
import { SwitchRow } from "../src/components/ui/SwitchRow";
import { TextField } from "../src/components/ui/TextField";
import { renderedText } from "./support/rendered-text";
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

  it("is as tall as a button and can be read-only", async () => {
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

  it("is one switch, the whole row: its label toggles it, there and back", async () => {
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

describe("ChipRow", () => {
  const row = (
    <ChipRow label="View">
      {["Overview", "Hard Sets"].map((label) => (
        <Chip key={label} label={label} selected={label === "Overview"} onPress={() => {}} />
      ))}
    </ChipRow>
  );
  const scrolled = () => screen.getByLabelText("View");

  it("stays on one line, and fades out only while more Chips follow", async () => {
    await render(row);
    expect(scrolled().props.horizontal).toBe(true);
    await fireEvent(scrolled(), "layout", { nativeEvent: { layout: { width: 200 } } });
    await fireEvent(scrolled(), "contentSizeChange", 320, 48);
    expect(screen.getByTestId("more-chips")).toBeTruthy();
    await fireEvent.scroll(scrolled(), { nativeEvent: { contentOffset: { x: 120 } } });
    expect(screen.queryByTestId("more-chips")).toBeNull();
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
    expect(screen.getByRole("checkbox", { name: "Equipment barbell" })).toHaveTextContent(/barbell$/);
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

describe("SearchField", () => {
  it("names itself, says what is typed and is emptied by its ✕", async () => {
    const onChangeText = jest.fn();
    await render(<SearchField label="Search exercises" value="" onChangeText={onChangeText} />);
    const field = screen.getByLabelText("Search exercises");
    expect(field.props.placeholder).toBe("Search exercises");
    expect(screen.queryByRole("button")).toBeNull();
    await fireEvent.changeText(field, "squat");
    expect(onChangeText).toHaveBeenLastCalledWith("squat");
    await screen.rerender(<SearchField label="Search exercises" value="squat" onChangeText={onChangeText} />);
    await fireEvent.press(screen.getByRole("button", { name: "Clear search" }));
    expect(onChangeText).toHaveBeenLastCalledWith("");
  });
});

describe("RoundButton with a count", () => {
  it("shows it on its corner, and nothing for none", async () => {
    await render(<RoundButton icon="tune-variant" accessibilityLabel="Filters, 2 on" count={2} onPress={() => {}} />);
    expect(screen.getByText("2")).toBeTruthy();
    await screen.rerender(<RoundButton icon="tune-variant" accessibilityLabel="Filters" count={0} onPress={() => {}} />);
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("ListRow with parts marked", () => {
  it("keeps its title whole and dims what is not marked", async () => {
    await render(
      <ListRow
        title="Barbell Squat"
        marked={[
          [0, 4],
          [8, 10],
        ]}
        titleLines={2}
        onPress={() => {}}
      />,
    );
    const title = screen.getByText("Barbell Squat");
    expect(title.props.numberOfLines).toBe(2);
    expect(title.props.className).toContain("text-text-muted");
    expect(screen.getByText("Barb").props.className).toBe("text-text");
    expect(screen.getByText("Sq").props.className).toBe("text-text");
    expect(screen.getByRole("button", { name: "Barbell Squat" })).toBeTruthy();
  });
});

describe("Screen with a header that stays", () => {
  it("keeps it over the keyboard, where another gives way", async () => {
    await render(
      <Screen headerStays header={<Text>Search</Text>}>
        <Text>Results</Text>
      </Screen>,
    );
    await act(() => {
      DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { height: 300, screenX: 0, screenY: 340, width: 320 } });
    });
    expect(screen.getByText("Search")).toBeTruthy();
    await screen.rerender(
      <Screen header={<Text>Search</Text>}>
        <Text>Results</Text>
      </Screen>,
    );
    expect(screen.queryByText("Search")).toBeNull();
    await act(() => {
      DeviceEventEmitter.emit("keyboardDidHide", {});
    });
  });
});

describe("Screen opened as the keyboard of the last one leaves", () => {
  const up = { screenX: 0, screenY: 340, width: 320, height: 300 };
  afterEach(() => jest.restoreAllMocks());

  it("takes its full height at once", async () => {
    jest.spyOn(Keyboard, "metrics").mockReturnValue(up);
    await render(<Screen>{null}</Screen>);
    expect(screen.getByTestId("screen")).toHaveStyle({ paddingBottom: 0 });
  });

  it("makes room for the keyboard of a field in focus", async () => {
    jest.spyOn(Keyboard, "metrics").mockReturnValue(up);
    jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue(Object.create(null));
    await render(<Screen>{null}</Screen>);
    expect(screen.getByTestId("screen")).toHaveStyle({ paddingBottom: 300 });
  });
});

describe("ListRow tone and chevron", () => {
  it("draws a danger row's title in danger", async () => {
    await render(
      <>
        <ListRow title="Delete" tone="danger" chevron={false} onPress={() => {}} />
        <ListRow title="Rename" onPress={() => {}} />
      </>,
    );
    const colorOf = (shown: string) => renderedText().find((text) => text.shown === shown)?.color;
    expect(colorOf("Delete")).toBe("danger");
    expect(colorOf("Rename")).toBe("text");
  });
});

describe("ItemMenu", () => {
  it("opens its entries as a sheet named for the item, runs one and closes", async () => {
    const rename = jest.fn();
    const remove = jest.fn();
    await render(
      <ItemMenu
        name="Upper A"
        items={[
          { label: "Rename", onPress: rename },
          { label: "Delete", danger: true, onPress: remove },
        ]}
      />,
    );
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "More options Upper A" }));
    expect(screen.getByTestId("bottom-sheet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rename Upper A" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Upper A" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Delete Upper A" }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(rename).not.toHaveBeenCalled();
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
  });

  it("closes without running anything on Android back or a tap above the sheet", async () => {
    const run = jest.fn();
    await render(<ItemMenu name="Upper A" items={[{ label: "Rename", onPress: run }]} />);
    await fireEvent.press(screen.getByRole("button", { name: "More options Upper A" }));
    await fireEvent(screen.getByTestId("bottom-sheet"), "requestClose");
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "More options Upper A" }));
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("BottomSheet with a draft", () => {
  it.each([
    ["Android back", () => fireEvent(screen.getByTestId("bottom-sheet"), "requestClose")],
    ["a tap above it", () => fireEvent.press(screen.getByRole("button", { name: "Close" }))],
  ])("stays open on %s, and closes only on Discard changes", async (_, dismiss) => {
    const onClose = jest.fn();
    await render(
      <BottomSheet title="Rename" unsaved onClose={onClose}>
        <Text>Draft</Text>
      </BottomSheet>,
    );
    expect(screen.queryByRole("button", { name: "Discard changes" })).toBeNull();
    await dismiss();
    await dismiss();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Draft")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Discard changes" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Snackbar", () => {
  it("says what happened and runs its action", async () => {
    const undo = jest.fn();
    await render(<Snackbar message="Deleted Upper A" actionLabel="Undo" onAction={undo} />);
    expect(screen.getByText("Deleted Upper A")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledTimes(1);
  });
});

describe("ReorderList", () => {
  const rows = (onReorder: (keys: string[]) => void) => (
    <ReorderList
      onReorder={onReorder}
      items={["A", "B", "C"].map((key) => ({
        key,
        label: key,
        render: (handle) => (
          <View>
            {handle}
            <Text>{`Row ${key}`}</Text>
          </View>
        ),
      }))}
    />
  );
  const layOut = async (height = 50) => {
    for (const row of screen.getAllByTestId("reorder-row")) {
      await fireEvent(row, "layout", { nativeEvent: { layout: { height, x: 0, y: 0, width: 300 } } });
    }
  };
  const dragBy = async (key: string, dy: number) => {
    const handle = screen.getByRole("adjustable", { name: `Reorder ${key}` });
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 200 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 200 + dy } });
    await fireEvent(handle, "responderRelease", { nativeEvent: { pageY: 200 + dy } });
  };

  it("reports the new order of the keys when a handle is dragged past a row, and by more than one", async () => {
    const onReorder = jest.fn();
    await render(rows(onReorder));
    await layOut();
    await dragBy("A", 60);
    expect(onReorder).toHaveBeenLastCalledWith(["B", "A", "C"]);
    await dragBy("A", 110);
    expect(onReorder).toHaveBeenLastCalledWith(["B", "C", "A"]);
    await dragBy("C", -110);
    expect(onReorder).toHaveBeenLastCalledWith(["C", "A", "B"]);
  });

  it("changes nothing for a drag that stays within the row's own place or is cancelled", async () => {
    const onReorder = jest.fn();
    await render(rows(onReorder));
    await layOut();
    await dragBy("B", 20);
    await dragBy("B", -20);
    const handle = screen.getByRole("adjustable", { name: "Reorder B" });
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 200 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 400 } });
    await fireEvent(handle, "responderTerminate", { nativeEvent: { pageY: 400 } });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("places a drag by the heights its rows reported, not by an equal share", async () => {
    const onReorder = jest.fn();
    await render(rows(onReorder));
    const [first, second, third] = screen.getAllByTestId("reorder-row");
    for (const [row, height] of [
      [first, 40],
      [second, 120],
      [third, 40],
    ] as const) {
      await fireEvent(row, "layout", { nativeEvent: { layout: { height, x: 0, y: 0, width: 300 } } });
    }
    // A's middle is at 20; 100 further is 120, inside B (40 to 160), not yet C.
    await dragBy("A", 100);
    expect(onReorder).toHaveBeenLastCalledWith(["B", "A", "C"]);
    await dragBy("A", 150);
    expect(onReorder).toHaveBeenLastCalledWith(["B", "C", "A"]);
  });

  it("is moved by a screen reader's increment and decrement, which stop at the ends", async () => {
    const onReorder = jest.fn();
    await render(rows(onReorder));
    const action = (key: string, actionName: string) =>
      fireEvent(screen.getByRole("adjustable", { name: `Reorder ${key}` }), "accessibilityAction", { nativeEvent: { actionName } });
    await action("A", "decrement");
    await action("C", "increment");
    expect(onReorder).not.toHaveBeenCalled();
    await action("B", "increment");
    expect(onReorder).toHaveBeenLastCalledWith(["A", "C", "B"]);
    await action("B", "decrement");
    expect(onReorder).toHaveBeenLastCalledWith(["B", "A", "C"]);
    expect(screen.getByRole("adjustable", { name: "Reorder B" })).toHaveProp("accessibilityValue", { text: "2 of 3" });
  });
});
