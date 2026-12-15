import { screen } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { openLift, press } from "./support/set-rows";

jest.mock("expo-router", () => ({ useFocusEffect: () => undefined, useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("../src/notifications/rest-notification", () => ({
  alertRestOver: jest.fn(async () => undefined),
  canAlertOnTime: jest.fn(async () => true),
  cancelRestEnd: jest.fn(async () => undefined),
  requestExactAlarmAccess: jest.fn(async () => undefined),
  scheduleRestEnd: jest.fn(async () => undefined),
}));
jest.setTimeout(60000);

// React Native gives a touch to a view only inside its parent's bounds, so hit slop cannot widen a cell past its column or
// its row. Jest runs no layout engine: a control's bounds are worked out from its minimum size and its column's width, which
// the table takes from fixed classes.

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const classesOf = (node: Node) => (typeof node.props.className === "string" ? node.props.className.split(/\s+/) : []);
const childrenOf = (node: Node) => (node.children ?? []).filter((child): child is Node => typeof child !== "string");
const styleOf = (node: Node) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ?? {};
const sized = (node: Node, prefix: string) => {
  const found = classesOf(node).find((name) => new RegExp(`^${prefix}-\\d+(\\.5)?$`).test(name));
  return found ? Number(found.slice(prefix.length + 1)) * 4 : 0;
};
/** What a node takes off the width of what is in it. */
const inset = (node: Node) =>
  2 * (sized(node, "p") + sized(node, "px")) + sized(node, "pl") + sized(node, "pr") + (classesOf(node).includes("border-l-4") ? 4 : 0);
/** `Screen`'s body pads what scrolls by 16 dp a side. */
const SCREEN_PADDING = 32;

/** Every set row, with what its ancestors take off the screen's width. */
const rowsOf = (node: Node, taken = 0): { row: Node; taken: number }[] =>
  node.props.testID === "set-row" ? [{ row: node, taken }] : childrenOf(node).flatMap((child) => rowsOf(child, taken + inset(node)));

const isControl = (node: Node) => node.type === "TextInput" || node.props.accessibilityRole === "button";
/** The controls of a column, with every view between the column and each. */
const controlsOf = (node: Node, above: Node[] = []): { control: Node; above: Node[] }[] =>
  isControl(node) ? [{ control: node, above }] : childrenOf(node).flatMap((child) => controlsOf(child, [...above, node]));

/** Every control of every row that is too small to press on a screen `width` dp wide. */
const tooSmall = (width: number) => {
  const found: string[] = [];
  let controls = 0;
  for (const { row, taken } of rowsOf({ type: "View", props: {}, children: [screen.toJSON() as unknown as Node].flat() })) {
    const columns = childrenOf(row);
    const fixed = columns.reduce((sum, column) => sum + sized(column, "w"), 0);
    const share = width - SCREEN_PADDING - taken - fixed - sized(row, "gap") * (columns.length - 1);
    for (const column of columns) {
      const across = (sized(column, "w") || share) - inset(column);
      for (const { control, above } of controlsOf(column)) {
        controls++;
        const label = String(control.props.accessibilityLabel);
        const target = /^Log(ged)? set /.test(label) ? 52 : 48;
        const centred = above.some((view) => classesOf(view).includes("items-center"));
        const wide = centred ? Number(styleOf(control).minWidth ?? 0) : across;
        const high = Number(styleOf(control).minHeight ?? 0);
        if (wide < target || high < target || wide > across) found.push(`${label}: ${wide}×${high} in ${across} dp, needs ${target}`);
        // Nothing between the row and the control may be shorter than the control.
        for (const view of above) {
          if (styleOf(view).height !== undefined || classesOf(view).some((name) => /^(h|max-h)-/.test(name))) {
            found.push(`${label}: clipped by a view of fixed height`);
          }
        }
      }
    }
  }
  return { found, controls };
};

const LOAD_TYPES: LoadType[] = ["external", "bodyweight", "assisted", "time", "distance"];
const CASES = LOAD_TYPES.flatMap((loadType) =>
  [false, true].flatMap((unilateral) => [false, true].map((superset) => ({ loadType, unilateral, superset }))),
);

it.each(CASES)(
  "gives each cell 48 dp, and each ✓ 52 dp, to press: $loadType, unilateral $unilateral, superset $superset",
  async ({ loadType, unilateral, superset }) => {
    await openLift({
      loadType,
      unilateral,
      superset,
      history: [
        [20, 8],
        [20, 8],
      ],
    });
    // One logged row among the rows still to log, its PREVIOUS a set of the same kind.
    await press("Log set 1 Lift");
    for (const width of [320, 360, 412]) {
      const { found, controls } = tooSmall(width);
      expect(found).toEqual([]);
      // Set column, PREVIOUS where it is a button, load, amount and ✓, over at least two rows.
      expect(controls).toBeGreaterThanOrEqual(loadType === "distance" ? 8 : 10);
    }
  },
);
