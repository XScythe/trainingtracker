import { render } from "@testing-library/react-native";
import fs from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { Text, View } from "react-native";
import { BottomSheet, SheetItem } from "../src/components/ui/BottomSheet";
import { Button } from "../src/components/ui/Button";
import { Card } from "../src/components/ui/Card";
import { CellButton } from "../src/components/ui/CellButton";
import { Chip } from "../src/components/ui/Chip";
import { EmptyState } from "../src/components/ui/EmptyState";
import { ListRow } from "../src/components/ui/ListRow";
import { NumberDisplay } from "../src/components/ui/NumberDisplay";
import { NumberField } from "../src/components/ui/NumberField";
import { ReorderList } from "../src/components/ui/ReorderList";
import { SectionHeader } from "../src/components/ui/SectionHeader";
import { Snackbar } from "../src/components/ui/Snackbar";
import { SwitchRow } from "../src/components/ui/SwitchRow";
import { TextField } from "../src/components/ui/TextField";
import { renderedText, textProblems } from "./support/rendered-text";

const none = () => {};
const BOTH = [false, true];

/** Every state of every primitive that draws text: each value of each prop that changes a color, font or size. */
const STATES: Record<string, [string, ReactElement][]> = {
  Button: (["primary", "secondary", "danger"] as const).flatMap((variant) =>
    BOTH.map((disabled): [string, ReactElement] => [
      `${variant}, disabled ${disabled}`,
      <Button key="b" variant={variant} disabled={disabled} label="Record set" onPress={none} />,
    ]),
  ),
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
  ).concat(
    BOTH.map((selected): [string, ReactElement] => [
      `selected ${selected}`,
      <ListRow key="l" selected={selected} onPress={none} title="Back Squat" subtitle="Barbell" />,
    ]),
  ),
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
  ),
  BottomSheet: BOTH.flatMap((destructive) =>
    BOTH.map((disabled): [string, ReactElement] => [
      `item destructive ${destructive}, disabled ${disabled}`,
      <BottomSheet key="s" title="Bench Press" onClose={none}>
        <SheetItem label="Swap" name="Bench Press" destructive={destructive} disabled={disabled} onPress={none} />
      </BottomSheet>,
    ]),
  ),
  ReorderList: [["at rest", <ReorderList key="r" items={[{ key: "a", label: "Bench Press" }]} onMove={none} />]],
  Snackbar: [
    ["with its action", <Snackbar key="s" message="Set deleted" actionLabel="Undo" name="set 1" onAction={none} onDismiss={none} />],
  ],
  EmptyState: [["with a message", <EmptyState key="e" title="Nothing planned" message="Create a Program." icon="calendar-blank" />]],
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
  const files = fs.readdirSync(path.join(__dirname, "../src/components/ui")).map((file) => file.replace(".tsx", ""));
  // Screen and Card hold what they are given, Icon and CheckButton are not text, and HeaderMenu's only text is its Buttons'.
  expect(files.sort()).toEqual([...Object.keys(STATES), "Screen", "Card", "Icon", "CheckButton", "HeaderMenu"].sort());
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
