// test-inputs: src/components/ui
import { render } from "@testing-library/react-native";
import fs from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { Text, View } from "react-native";
import { BottomSheet } from "../src/components/ui/BottomSheet";
import { Button } from "../src/components/ui/Button";
import { Card } from "../src/components/ui/Card";
import { CellButton } from "../src/components/ui/CellButton";
import { Chip } from "../src/components/ui/Chip";
import { ChoiceRow } from "../src/components/ui/ChoiceRow";
import { ConfirmSheet } from "../src/components/ui/ConfirmSheet";
import { EmptyState } from "../src/components/ui/EmptyState";
import { HeaderButton } from "../src/components/ui/HeaderButton";
import { ListRow } from "../src/components/ui/ListRow";
import { NumberDisplay } from "../src/components/ui/NumberDisplay";
import { NumberField } from "../src/components/ui/NumberField";
import { FigureStepper } from "../src/components/ui/FigureStepper";
import { NumberStepper } from "../src/components/ui/NumberStepper";
import { SectionHeader } from "../src/components/ui/SectionHeader";
import { Snackbar } from "../src/components/ui/Snackbar";
import { BarRow } from "../src/components/ui/BarRow";
import { IconHeader } from "../src/components/ui/IconHeader";
import { RoundButton } from "../src/components/ui/RoundButton";
import { PhotoTile } from "../src/components/ui/PhotoTile";
import { Scale } from "../src/components/ui/Scale";
import { SearchField } from "../src/components/ui/SearchField";
import { SwitchRow } from "../src/components/ui/SwitchRow";
import { Tag } from "../src/components/ui/Tag";
import { TextField } from "../src/components/ui/TextField";
import { TimeField } from "../src/components/ui/TimeField";
import { renderedText, textProblems } from "./support/rendered-text";

const none = () => {};
const BOTH = [false, true];

/** Every state of every primitive that draws text: each value of each prop that changes a color, font or size. */
const STATES: Record<string, [string, ReactElement][]> = {
  RoundButton: [
    ["with a count", <RoundButton key="r" look="plain" icon="tune-variant" accessibilityLabel="Filters" count={2} onPress={none} />],
  ],
  SearchField: ["", "squat"].map((value) => [
    `holding "${value}"`,
    <SearchField key="f" label="Search" value={value} onChangeText={none} />,
  ]),
  HeaderButton: [["a label", <HeaderButton key="h" label="Programs" onPress={none} />]],
  Button: (["primary", "secondary", "danger"] as const).flatMap((variant) =>
    BOTH.map((disabled): [string, ReactElement] => [
      `${variant}, disabled ${disabled}`,
      <Button key="b" variant={variant} disabled={disabled} label="Record set" onPress={none} />,
    ]),
  ),
  BottomSheet: [
    [
      "with an action beside its title",
      <BottomSheet key="a" title="Set 2" action={<Button label="Done" onPress={none} />} onClose={none}>
        <Scale small tone="chosen" stages={[{ value: 1, text: "Drop", accessibilityLabel: "Drop" }]} selected={1} onChoose={none} />
      </BottomSheet>,
    ],
    [
      "with choices",
      <BottomSheet key="s" title="Training days per week" onClose={none}>
        <ListRow title="3 days per week" selected onPress={none} />
      </BottomSheet>,
    ],
  ],
  Chip: BOTH.flatMap((selected) =>
    BOTH.map((disabled): [string, ReactElement] => [
      `selected ${selected}, disabled ${disabled}`,
      <Chip key="c" selected={selected} disabled={disabled} label="Working" onPress={none} />,
    ]),
  ),
  ListRow: BOTH.flatMap((disabled) =>
    BOTH.map((pressable): [string, ReactElement] => [
      `disabled ${disabled}, pressable ${pressable}`,
      <ListRow key="l" disabled={disabled} onPress={pressable ? none : undefined} title="Back Squat" subtitle="Barbell" />,
    ]),
  )
    .concat(
      BOTH.map((selected): [string, ReactElement] => [
        `selected ${selected}`,
        <ListRow key="l" selected={selected} onPress={none} title="Back Squat" subtitle="Barbell" />,
      ]),
    )
    .concat([["marked", <ListRow key="l" marked={[[5, 10]]} onPress={none} title="Back Squat" />]])
    .concat([["danger", <ListRow key="l" tone="danger" chevron={false} onPress={none} title="Delete" />]]),
  Tag: (["plain", "tonal", "warning"] as const).map((tone): [string, ReactElement] => [
    tone,
    <Tag key="t" tone={tone} icon="dumbbell" label="Barbell" accessibilityLabel="Equipment barbell" />,
  ]),
  ConfirmSheet: [
    [
      "asking",
      <ConfirmSheet
        key="s"
        title="Delete Upper A?"
        message="This cannot be undone."
        confirmLabel="Delete Session"
        name="Upper A"
        onConfirm={none}
        onClose={none}
      />,
    ],
  ],
  Snackbar: [["with Undo", <Snackbar key="s" message="Deleted Upper A" actionLabel="Undo" onAction={none} />]],
  TextField: BOTH.flatMap((editable) =>
    BOTH.flatMap((error) =>
      ["Upper A", ""].map((value): [string, ReactElement] => [
        `editable ${editable}, error ${error}, value "${value}"`,
        <TextField key="t" editable={editable} error={error ? "Too long." : undefined} value={value} label="Name" placeholder="e.g." />,
      ]),
    ),
  ),
  NumberField: ["", "0", "5", "10", "8x"].map((value): [string, ReactElement] => [
    `value ${value} of 0 to 10`,
    <NumberField key="n" value={value} min={0} max={10} label="Reps" onChange={none} />,
  ]),
  NumberStepper: ["", "8", "102.5"].map((value): [string, ReactElement] => [
    `value "${value}"`,
    <NumberStepper key="n" label="Load (kg)" name="set 1 Bench Press" unit="kg" value={value} onChangeText={none} onStep={none} />,
  ]),
  NumberDisplay: (["display", "title"] as const)
    .flatMap((size) =>
      BOTH.flatMap((highlight) =>
        ["Load", undefined].map((label): [string, ReactElement] => [
          `${size}, highlight ${highlight}, label ${label}`,
          <NumberDisplay key="d" size={size} highlight={highlight} label={label} value="100" unit="kg" />,
        ]),
      ),
    )
    .concat(
      (["display", "title", "row"] as const).flatMap((size) =>
        BOTH.map((muted): [string, ReactElement] => [
          `${size}, typed into, muted ${muted}`,
          <NumberDisplay key="d" size={size} muted={muted} label="Load (kg)" value="100" onChangeText={none} />,
        ]),
      ),
    ),
  ChoiceRow: BOTH.map((selected): [string, ReactElement] => [
    `chosen ${selected}`,
    <ChoiceRow key="c" icon="weight-lifter" label="Strength" detail="Lift heavier" selected={selected} onPress={none} />,
  ]),
  SwitchRow: BOTH.map((value): [string, ReactElement] => [
    `on ${value}`,
    <SwitchRow key="w" value={value} label="Also update the Workout Template" onValueChange={none} />,
  ]),
  SectionHeader: [
    ["heading", <SectionHeader key="s" title="Next Up" />],
    ["title", <SectionHeader key="s" variant="title" title="Upper A" />],
  ],
  CellButton: BOTH.flatMap((muted) =>
    BOTH.map((pressable): [string, ReactElement] => [
      `muted ${muted}, pressable ${pressable}`,
      <CellButton key="c" muted={muted} onPress={pressable ? none : undefined} accessibilityLabel="Previous set 1" text="60 × 8" />,
    ]),
  ).concat(
    BOTH.map((progress): [string, ReactElement] => [
      `with a detail, progress ${progress}`,
      <CellButton key="c" muted detail="+1 rep" progress={progress} accessibilityLabel="Previous set 1" text="60 × 8" />,
    ]),
  ),
  BarRow: BOTH.map((ranged): [string, ReactElement] => [
    `with a range ${ranged}`,
    <BarRow
      key="b"
      label="Chest"
      detail="Add 7"
      text="3"
      unit="sets"
      value={3}
      range={ranged ? { min: 10, max: 20 } : undefined}
      accessibilityLabel="chest: 3"
    />,
  ]),
  FigureStepper: (["large", "small"] as const).flatMap((size) =>
    ["", "20", "12.25"].map((value): [string, ReactElement] => [
      `${size}, value "${value}"`,
      <FigureStepper key="f" size={size} label="Duration (min)" unit="min" value={value} onChangeText={none} onStep={none} />,
    ]),
  ),
  PhotoTile: BOTH.map((selected): [string, ReactElement] => [
    `chosen ${selected}`,
    <PhotoTile key="p" label="Chest" accessibilityLabel="Muscle chest" photo={null} selected={selected} onPress={none} />,
  ]),
  Scale: [null, 1]
    .map((selected): [string, ReactElement] => [
      `chosen ${selected}`,
      <Scale
        key="s"
        stages={[0, 1, 2].map((value) => ({ value, text: String(value), accessibilityLabel: `${value} left` }))}
        selected={selected}
        onChoose={none}
      />,
    ])
    .concat(
      ([undefined, "speedometer"] as const).map((icon): [string, ReactElement] => [
        `chosen in its tone, icon ${icon}`,
        <Scale
          key="s"
          tone="chosen"
          label="Intensity"
          stages={["Easy", "Moderate"].map((value) => ({ value, icon, text: value, accessibilityLabel: value }))}
          selected="Easy"
          onChoose={none}
        />,
      ]),
    ),
  TimeField: [["a time", <TimeField key="t" value={1080} onChange={none} />]],
  IconHeader: [["with its icon", <IconHeader key="i" icon="dumbbell" title="Hard Sets" />]],
  EmptyState: [
    ["with a message", <EmptyState key="e" title="Nothing planned" message="Create a Program." icon="calendar-blank" />],
    ["quiet", <EmptyState key="e" quiet title="No Sessions yet." />],
  ],
};

const SURFACES = ["bg-bg", "bg-surface", "bg-surface-raised"];

describe.each(Object.entries(STATES))("text of %s", (_, states) => {
  it.each(states)("is allowed by the style guide on every surface: %s", async (_state, element) => {
    for (const surface of SURFACES) {
      const { unmount } = await render(<View className={surface}>{element}</View>);
      expect(renderedText().length).toBeGreaterThan(0);
      expect(textProblems()).toEqual([]);
      await unmount();
    }
  });
});

it("has the states of every primitive that draws text", () => {
  const files = fs.readdirSync(path.join(__dirname, "../src/components/ui")).map((file) => file.replace(/\.tsx?$/, ""));
  // Screen, Card, ChipRow and PressArea hold what they are given, Icon, CheckButton and ProgressBar are not text, HeaderMenu's only text is its Buttons',
  // ItemMenu's is a BottomSheet's ListRows, ReorderList and EditableRow draw only a handle and a ⋮, and Columns draws no text. Glass holds what it is given, over what bars, barSpace and
  // glassEdge say; src/theme/theme.test.ts measures the text of ScreenFrame and TabBar on it. fieldInFocus draws nothing.
  expect(files.sort()).toEqual(
    [
      ...Object.keys(STATES),
      "Screen",
      "Card",
      "ChipRow",
      "PressArea",
      "Icon",
      "CheckButton",
      "ProgressBar",
      "HeaderMenu",
      "ItemMenu",
      "ReorderList",
      "EditableRow",
      "Columns",
      "Glass",
      "glassEdge",
      "bars",
      "barSpace",
      "fieldInFocus",
      "ScreenFrame",
      "TabBar",
    ].sort(),
  );
});

describe("the check on rendered text", () => {
  it.each([
    ["small subtle text", "font-body text-body text-text-subtle"],
    ["a color with no row for its background", "font-body text-body text-on-accent"],
    ["a legacy class drawn in a color not allowed there", "font-body text-body text-white"],
    ["text with no color", "font-body text-body"],
    ["text with no family", "text-body text-text"],
    ["text with no size", "font-body text-text"],
  ])("refuses %s", async (_, className) => {
    await render(<Text className={className}>x</Text>);
    expect(textProblems()).not.toEqual([]);
  });

  it("reads a nested Text in its parent's color and a card's background", async () => {
    await render(
      <Card>
        <Text className="font-body text-body text-text">
          one <Text>two</Text>
        </Text>
      </Card>,
    );
    expect(renderedText().map((t) => [t.shown, t.color, t.background])).toEqual([
      ["one ", "text", "surface"],
      ["two", "text", "surface"],
    ]);
  });
});
