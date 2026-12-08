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
  ])("rejects %s", async (_what, footer, why) => {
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
    expect(row()).toEqual({ minHeight: 56, height: 56, width: (320 - 32 - 16) / 3, topAboveBottom: 16 + 56 + 8 + 56 });
  });
});
