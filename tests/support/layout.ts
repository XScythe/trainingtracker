import { screen } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import tokens from "../../src/theme/tokens.json";

// Jest runs no layout engine, so this reads the layout from what is rendered: minimum heights, line heights, and the
// column gaps and paddings of the classes (4 dp to a step). Enough for the footer of `Screen`, a column of controls.

type Node = { type: string; props: { className?: string; style?: unknown; testID?: string }; children: (Node | string)[] | null };

const classesOf = (node: Node) => (node.props.className ?? "").split(/\s+/);
const steps = (node: Node, ...prefixes: string[]) => {
  for (const prefix of prefixes) {
    const found = classesOf(node).find((name) => new RegExp(`^${prefix}-\\d+$`).test(name));
    if (found) return Number(found.slice(prefix.length + 1)) * 4;
  }
  return 0;
};
const minHeightOf = (node: Node) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)?.minHeight;
const lineHeightOf = (node: Node) => {
  const size = Object.entries(tokens.fontSize).find(([name]) => classesOf(node).includes(`text-${name}`));
  return size ? Number.parseInt(size[1][1]!, 10) : 0;
};

const childrenOf = (node: Node) => (node.children ?? []).filter((child): child is Node => typeof child !== "string");

const heightOf = (node: Node): number => {
  if (node.type === "Text") return lineHeightOf(node);
  const children = childrenOf(node).map(heightOf);
  const inner = classesOf(node).includes("flex-row")
    ? Math.max(0, ...children)
    : children.reduce((a, b) => a + b, 0) + steps(node, "gap") * Math.max(0, children.length - 1);
  const padded = inner + steps(node, "pt", "py", "p") + steps(node, "pb", "py", "p");
  return Math.max(padded, Number(minHeightOf(node) ?? 0));
};

const find = (node: Node, test: (node: Node) => boolean): Node | undefined =>
  test(node) ? node : childrenOf(node).reduce<Node | undefined>((found, child) => found ?? find(child, test), undefined);

const tree = (): Node => ({ type: "View", props: {}, children: [screen.toJSON() as Node].flat() });

/**
 * Where the control named `name` is drawn in the screen's pinned footer: its minimum height, and how far its top is
 * above the bottom of the screen's safe area. Throws when it is not in the footer, or the footer is not last on screen.
 */
export const footerLayout = (name: string): { minHeight: number; topAboveBottom: number } => {
  const holder = find(tree(), (node) => childrenOf(node).some((child) => child.props.testID === "screen-footer"));
  const footer = holder && childrenOf(holder).at(-1);
  if (!holder || footer?.props.testID !== "screen-footer") throw new Error("no pinned footer at the bottom of the screen");
  const body = childrenOf(holder).find((child) => child.props.testID === "screen-body");
  if (!body || !classesOf(body).includes("flex-1")) throw new Error("the body does not push the footer to the bottom");
  const label = (node: Node) => (node.props as { accessibilityLabel?: string }).accessibilityLabel;

  /** The distance from the bottom of `node` to the top of the control inside it. */
  const reach = (node: Node): number | undefined => {
    if (label(node) === name) return heightOf(node);
    const children = childrenOf(node);
    let below = steps(node, "pb", "py", "p");
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const inside = reach(children[i]!);
      if (inside !== undefined) return below + inside;
      if (!classesOf(node).includes("flex-row")) below += heightOf(children[i]!) + steps(node, "gap");
    }
    return undefined;
  };
  const control = find(footer, (node) => label(node) === name);
  if (!control) throw new Error(`"${name}" is not in the screen's footer`);
  return { minHeight: Number(minHeightOf(control) ?? 0), topAboveBottom: reach(footer)! };
};
