import { screen } from "@testing-library/react-native";
import { allows, isLarge, tokenOf } from "../../src/theme/allowed-pairs";
import { colors, fonts } from "../../src/theme";

type Props = {
  className?: string;
  value?: string;
  placeholder?: string;
  placeholderTextColor?: string;
  importantForAccessibility?: string;
};
type Node = { type: string; props: Props; children: (Node | string)[] | null };

export type RenderedText = {
  shown: string;
  color: string | undefined;
  background: string;
  large: boolean;
  /** Has both a font family and a size of the type scale. */
  typeset: boolean;
};

const SIZES = ["display", "timer", "title", "heading", "row", "body", "caption"].map((size) => `text-${size}`);

/** Every piece of text on screen, with what it is drawn in. Icons are not text. */
export const renderedText = (): RenderedText[] => {
  const found: RenderedText[] = [];
  const visit = (node: Node | string, background: string, inherited: string[]) => {
    if (typeof node === "string" || node.props.importantForAccessibility === "no-hide-descendants") return;
    const classes = (node.props.className ?? "").split(/\s+/).filter(Boolean);
    const behind = tokenOf(classes, "bg") ?? background;
    if (node.type === "Text" || node.type === "TextInput") {
      const own = [...classes, ...inherited];
      const typeset = Object.keys(fonts).some((f) => own.includes(`font-${f}`)) && SIZES.some((size) => own.includes(size));
      const add = (shown: string, color: string | undefined) =>
        found.push({ shown, color, background: behind, large: isLarge(own), typeset });
      if (node.type === "Text") {
        const shown = (node.children ?? []).filter((child) => typeof child === "string").join("");
        if (shown) add(shown, tokenOf(own, "text"));
      } else if (node.props.value) add(node.props.value, tokenOf(own, "text"));
      else if (node.props.placeholder) {
        const hex = node.props.placeholderTextColor;
        add(node.props.placeholder, Object.entries(colors).find(([, value]) => value === hex)?.[0]);
      }
      for (const child of node.children ?? []) visit(child, behind, own);
      return;
    }
    for (const child of node.children ?? []) visit(child, behind, inherited);
  };
  const tree = screen.toJSON() as Node | Node[] | null;
  for (const node of Array.isArray(tree) ? tree : tree ? [tree] : []) visit(node, "bg", []);
  return found;
};

/** What is wrong with the text on screen, by the style guide: its color pair, its font or its size. */
export const textProblems = (): string[] =>
  renderedText().flatMap(({ shown, color, background, large, typeset }) => [
    ...(color && allows(color, background, large)
      ? []
      : [`"${shown}": ${color ?? "no color"} on ${background}${large ? " (large)" : ""} is not an allowed pair`]),
    ...(typeset ? [] : [`"${shown}": needs a font family and a size`]),
  ]);
