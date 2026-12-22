import { render } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Text, View } from "react-native";
import { Button } from "../src/components/ui/Button";
import { Screen } from "../src/components/ui/Screen";
import { footerLayout } from "./support/layout";

// The reader of footer bounds must reject the layouts it exists to keep out, or the screen test that uses it proves nothing.

const none = () => {};
const large = (label: string) => <Button size="large" label={label} onPress={none} />;
const share = (label: string) => <View className="flex-1">{large(label)}</View>;
const read = async (footer: ReactElement) => {
  await render(<Screen footer={footer}>{null}</Screen>);
  return () => footerLayout("Skip rest", { width: 320, fontScale: 2 });
};

describe("the reader of footer bounds", () => {
  it.each([
    [
      "a row that may wrap",
      <View key="f" className="flex-row flex-wrap gap-2">
        {share("Skip rest")}
        {share("+15 s")}
      </View>,
      "can wrap",
    ],
    [
      "a row whose children take their own widths",
      <View key="f" className="flex-row gap-2">
        <View className="grow">{large("Skip rest")}</View>
        <View className="grow">{large("+15 s")}</View>
      </View>,
      "does not share its width",
    ],
    [
      "a wrapping row below the control",
      <View key="f" className="gap-2">
        {large("Skip rest")}
        <View className="flex-row flex-wrap gap-2">
          {share("+15 s")}
          {share("−15 s")}
        </View>
      </View>,
      "can wrap",
    ],
    [
      "a text below the control that may take two lines",
      <View key="f" className="gap-2">
        {large("Skip rest")}
        <Text className="text-caption">Bench Press · set 2</Text>
      </View>,
      "can wrap",
    ],
    ["a control whose label may wrap", <Button key="f" label="Skip rest" onPress={none} />, "cut off"],
    [
      "a label that may not shrink to its share of the control's row",
      <View key="f" accessibilityLabel="Skip rest" className="flex-row">
        <Text numberOfLines={1} adjustsFontSizeToFit className="text-heading">
          Skip rest
        </Text>
      </View>,
      "cut off",
    ],
    ...(
      [
        ["a share that grows twice as fast", "flex-1 grow-[2]", undefined],
        ["a share with another flex", "flex-1 flex-[2]", undefined],
        ["a share with a minimum width", "flex-1 min-w-40", undefined],
        ["a share with a width", "flex-1 basis-40", undefined],
        ["a share with a margin of its own", "flex-1 ml-8", undefined],
        ["a share styled to grow", "flex-1", { flexGrow: 2 }],
        ["a share styled with a width", "flex-1", [{ minWidth: 160 }]],
      ] as const
    ).map(([what, className, style]) => [
      what,
      <View key="f" className="flex-row gap-2">
        <View className={className} style={style}>
          {large("Skip rest")}
        </View>
        {share("+15 s")}
      </View>,
      "uneven",
    ]),
    ...(
      [
        ["a smaller label on the countdown's line", "text-caption", false],
        ["a smaller label two texts down", "text-caption", true],
        ["a bigger number on a label's line", "text-display", false],
      ] as const
    ).map(([what, size, deeper]) => [
      what,
      <View key="f" className="flex-row gap-2">
        <Text numberOfLines={1} className="flex-1 text-timer">
          {deeper ? (
            <Text>
              <Text className={size}>Rest </Text>
            </Text>
          ) : (
            <Text className={size}>Rest </Text>
          )}
          2:30
        </Text>
        <View className="w-14">{large("Skip rest")}</View>
      </View>,
      "two sizes on one line",
    ]),
    [
      "a countdown in the controls' row",
      <View key="f" className="flex-row gap-2">
        <Text numberOfLines={1} className="text-caption">
          Rest 2:30
        </Text>
        {share("Skip rest")}
      </View>,
      "does not share its width",
    ],
  ] as [string, ReactElement, string][])("rejects %s", async (_what, footer, why) => {
    expect(await read(footer)).toThrow(why);
  });

  it("reports controls stacked one per line out of the bottom third of a 600 dp screen", async () => {
    const stacked = await read(
      <View className="gap-2">
        {large("Skip rest")}
        {large("+15 s")}
        {large("Record set")}
      </View>,
    );
    expect(stacked().topAboveBottom + 48).toBeGreaterThan(600 / 3);
  });

  it("reads one row of shares above one button", async () => {
    const row = await read(
      <View className="gap-2">
        <View className="flex-row gap-2">
          {share("−15 s")}
          {share("+15 s")}
          {share("Skip rest")}
        </View>
        {large("Record set")}
      </View>,
    );
    expect(row()).toEqual({ minHeight: 52, height: 52, width: (320 - 32 - 16) / 3, topAboveBottom: 16 + 52 + 8 + 52 });
  });
});
