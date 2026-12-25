import { screen } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import tokens from "../../src/theme/tokens.json";

// Jest runs no layout engine, and cannot measure text. So the bounds of a footer control are worked out only where text
// measurement cannot change them: every text in or below the control is one line whose size is read from its props, and a
// row never wraps, its children either of a fixed width or sharing equally what is left, and no class or style of a share
// resizes it. Anything else there throws, rather than being guessed.
// Heights come from minimum heights, line heights at the system's text size, and the gaps and paddings of the classes
// (4 dp to a step). What is above a control cannot move it in a footer pinned to the bottom, and is not read.

type Props = {
  className?: string;
  style?: unknown;
  testID?: string;
  accessibilityLabel?: string;
  numberOfLines?: number;
  adjustsFontSizeToFit?: boolean;
  allowFontScaling?: boolean;
  maxFontSizeMultiplier?: number;
};
type Node = { type: string; props: Props; children: (Node | string)[] | null };

const classesOf = (node: Node) => (node.props.className ?? "").split(/\s+/);
const steps = (node: Node, ...prefixes: string[]) => {
  for (const prefix of prefixes) {
    const found = classesOf(node).find((name) => new RegExp(`^${prefix}-\\d+$`).test(name));
    if (found) return Number(found.slice(prefix.length + 1)) * 4;
  }
  return 0;
};
const minHeightOf = (node: Node) => Number(StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)?.minHeight ?? 0);
const childrenOf = (node: Node) => (node.children ?? []).filter((child): child is Node => typeof child !== "string");
const isRow = (node: Node) => classesOf(node).includes("flex-row");

/** A share of the row's width: `flex-1` and no width of its own. */
const isShare = (node: Node) => classesOf(node).includes("flex-1") && steps(node, "w") === 0;
/** A child of a fixed width, which takes exactly that width and no more. */
const isFixed = (node: Node) => !classesOf(node).includes("flex-1") && steps(node, "w") > 0;

/** Classes and style keys that would give one share more or less of the row than the others. A fixed width is its own. */
const RESIZING_CLASS = /^-?(?:flex-(?!(?:1|row|col|wrap|nowrap)$)|grow-|basis-|(?:min-|max-)?w-|size-|m-|mx-|ml-|mr-|ms-|me-)/;
const RESIZING_STYLE = /^(?:flex|flexGrow|flexBasis|width|minWidth|maxWidth|margin|marginHorizontal|margin(?:Left|Right|Start|End))$/;
const resizes = (node: Node) =>
  classesOf(node).some((name) => !/^w-\d+$/.test(name) && RESIZING_CLASS.test(name)) ||
  Object.keys(StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ?? {}).some((key) => RESIZING_STYLE.test(key));

/** The children of a row, which are fixed widths or equal shares of the rest, so none can wrap or run off the screen. */
const shares = (row: Node) => {
  const children = childrenOf(row);
  if (children.length < 2) return children;
  if (classesOf(row).includes("flex-wrap")) throw new Error("a row in the footer can wrap onto a second line");
  if (!children.every((child) => isShare(child) || isFixed(child))) {
    throw new Error("a row in the footer does not share its width");
  }
  if (children.some(resizes)) throw new Error("a row in the footer has uneven shares");
  return children;
};

const sizeOf = (node: Node) => Object.entries(tokens.fontSize).find(([name]) => classesOf(node).includes(`text-${name}`));

/** An icon is drawn as a character, of a size in dp that the system's text size leaves alone. */
const iconSizeOf = (node: Node) => {
  const { fontFamily, fontSize } = StyleSheet.flatten(node.props.style as StyleProp<TextStyle>) ?? {};
  return node.type === "Text" && node.props.allowFontScaling === false && fontFamily === "material-community" ? fontSize : undefined;
};

/** A text inside a line that names a size of its own, at any depth. */
const nestsASize = (node: Node): boolean => childrenOf(node).some((child) => sizeOf(child) !== undefined || nestsASize(child));

const textHeight = (node: Node, fontScale: number) => {
  if (node.props.numberOfLines !== 1) throw new Error("a text in the footer can wrap onto a second line");
  // Android gives the whole line the line height of a size nested in it, which cuts off a bigger one.
  if (nestsASize(node)) throw new Error("a text in the footer has two sizes on one line, which clips the bigger one");
  const size = sizeOf(node);
  if (!size) throw new Error("a text in the footer has no size of the type scale");
  return Number.parseInt(size[1][1], 10) * Math.min(fontScale, node.props.maxFontSizeMultiplier || fontScale);
};

const heightOf = (node: Node, fontScale: number): number => {
  const icon = iconSizeOf(node);
  if (icon !== undefined) return icon;
  if (node.type === "Text") return textHeight(node, fontScale);
  const children = (isRow(node) ? shares(node) : childrenOf(node)).map((child) => heightOf(child, fontScale));
  const inner = isRow(node)
    ? Math.max(0, ...children)
    : children.reduce((a, b) => a + b, 0) + steps(node, "gap") * Math.max(0, children.length - 1);
  const padded = inner + steps(node, "pt", "py", "p") + steps(node, "pb", "py", "p");
  return Math.max(padded, minHeightOf(node));
};

const find = (node: Node, test: (node: Node) => boolean): Node | undefined =>
  test(node) ? node : childrenOf(node).reduce<Node | undefined>((found, child) => found ?? find(child, test), undefined);

const tree = (): Node => ({ type: "View", props: {}, children: [screen.toJSON() as Node].flat() });

/** A label that does not fit its share of a row is made smaller, not cut off; in a row, only a text that may shrink is. */
const checkLabels = (node: Node) => {
  for (const child of childrenOf(node)) {
    if (child.type === "Text" && iconSizeOf(child) === undefined) {
      const held = !isRow(node) || classesOf(child).includes("shrink");
      if (child.props.adjustsFontSizeToFit !== true || !held) throw new Error("a control's label can be cut off");
    }
    checkLabels(child);
  }
};

/**
 * Where the control named `name` is drawn in the screen's pinned footer, on a screen `width` dp wide at the system text
 * size `fontScale`: its minimum and actual height, its width, and how far its top is above the bottom of the screen's
 * safe area. Throws when it is not in the footer, the footer is not last on screen, or its bounds depend on measuring text.
 */
export const footerLayout = (name: string, { width, fontScale }: { width: number; fontScale: number }) => {
  // The footer stands in a view that slides, the last of the screen.
  const holder = find(tree(), (node) => node.props.testID === "screen");
  const footer = holder && childrenOf(childrenOf(holder).at(-1) ?? holder)[0];
  if (!holder || footer?.props.testID !== "screen-footer") throw new Error("no pinned footer at the bottom of the screen");
  const body = childrenOf(holder).find((child) => child.props.testID === "screen-body");
  if (!body || !classesOf(body).includes("flex-1")) throw new Error("the body does not push the footer to the bottom");
  const isControl = (node: Node) => node.props.accessibilityLabel === name;
  const control = find(footer, isControl);
  if (!control) throw new Error(`"${name}" is not in the screen's footer`);
  checkLabels(control);

  /** For `node`, which holds the control: from its bottom to the control's top, and the control's width within `across`. */
  const reach = (node: Node, across: number): { top: number; width: number } => {
    if (isControl(node)) return { top: heightOf(node, fontScale), width: across };
    const children = childrenOf(node);
    const at = children.findIndex((child) => find(child, isControl));
    const inside = across - 2 * steps(node, "px", "p");
    if (isRow(node)) {
      const all = shares(node);
      const fixed = all.reduce((sum, child) => sum + (isFixed(child) ? steps(child, "w") : 0), 0);
      const count = all.filter(isShare).length;
      const share = (inside - fixed - steps(node, "gap") * (all.length - 1)) / count;
      const found = reach(children[at], isFixed(children[at]) ? steps(children[at], "w") : share);
      // Every share is stretched to the row's height, so the control starts at the top of the row.
      return { top: heightOf(node, fontScale), width: found.width };
    }
    const found = reach(children[at], inside);
    const below = children.slice(at + 1).reduce((sum, child) => sum + heightOf(child, fontScale) + steps(node, "gap"), 0);
    return { top: steps(node, "pb", "py", "p") + below + found.top, width: found.width };
  };
  const found = reach(footer, width);
  return { minHeight: minHeightOf(control), height: heightOf(control, fontScale), width: found.width, topAboveBottom: found.top };
};
