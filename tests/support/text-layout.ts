// test-inputs: none
import { screen } from "@testing-library/react-native";
import fs from "node:fs";
import path from "node:path";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import tokens from "../../src/theme/tokens.json";

// Jest lays nothing out, so this does the part of Android's layout a row of columns needs: padding, left borders, gaps,
// fixed and minimum widths, `flex-1` shares and content-sized children, measured with the glyph widths of the app's own
// font files. It reads only the classes named below and `minWidth`, and assumes the default font scale.

const FONT_FILES: Record<string, string> = {
  "font-display": "geist/700Bold/Geist_700Bold.ttf",
  "font-body": "geist/400Regular/Geist_400Regular.ttf",
  "font-strong": "geist/600SemiBold/Geist_600SemiBold.ttf",
};

/** The advance of each character, in em: from the font's `cmap` (format 4) and `hmtx` tables. */
const advancesOf = (file: string) => {
  const font = fs.readFileSync(path.resolve(__dirname, "../../node_modules/@expo-google-fonts", file));
  const u16 = (at: number) => font.readUInt16BE(at);
  const tables = new Map(
    Array.from({ length: u16(4) }, (_, i) => {
      const at = 12 + i * 16;
      return [font.toString("latin1", at, at + 4), font.readUInt32BE(at + 8)];
    }),
  );
  const [head, hhea, hmtx, cmap] = ["head", "hhea", "hmtx", "cmap"].map((tag) => tables.get(tag)!);
  const subtable = Array.from({ length: u16(cmap + 2) }, (_, i) => cmap + font.readUInt32BE(cmap + 8 + i * 8)).find((at) => u16(at) === 4)!;
  const segments = u16(subtable + 6) / 2;
  const glyphOf = (code: number) => {
    for (let i = 0; i < segments; i += 1) {
      const end = subtable + 14 + i * 2;
      if (code > u16(end)) continue;
      const start = end + segments * 2 + 2;
      if (code < u16(start)) return 0;
      const delta = start + segments * 2;
      const range = delta + segments * 2;
      if (u16(range) === 0) return (code + u16(delta)) & 0xffff;
      const glyph = u16(range + u16(range) + (code - u16(start)) * 2);
      return glyph === 0 ? 0 : (glyph + u16(delta)) & 0xffff;
    }
    return 0;
  };
  const metrics = u16(hhea + 34);
  return (character: string) => u16(hmtx + Math.min(glyphOf(character.codePointAt(0)!), metrics - 1) * 4) / u16(head + 18);
};

const fontsRead = new Map<string, (character: string) => number>();

const textWidth = (text: string, classes: string[]) => {
  const family = classes.find((name) => name in FONT_FILES);
  const size = Object.entries(tokens.fontSize).find(([name]) => classes.includes(`text-${name}`));
  if (!family || !size) throw new Error(`"${text}" has no font family or size to measure`);
  const advance = fontsRead.get(family) ?? advancesOf(FONT_FILES[family]);
  fontsRead.set(family, advance);
  // Tabular figures are all one width: take the widest digit's.
  const digit = Math.max(...Array.from("0123456789", (c) => advance(c)));
  const ems = Array.from(text).reduce((total, c) => total + (/\d/.test(c) ? digit : advance(c)), 0);
  return ems * Number.parseInt(size[1][0], 10);
};

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

export type PlacedText = {
  shown: string;
  /** The nearest `testID` at or above it. */
  testID: string | undefined;
  left: number;
  width: number;
  /** The width all of it takes on one line at full size. */
  line: number;
  /** The width of its longest word: with less, Android breaks the word apart. */
  needs: number;
  /** The right edge of the nearest view with a `testID` above it, past which nothing of it is drawn in full. */
  end: number;
};

const classesOf = (node: Node) => [node.props.className, node.props.contentContainerClassName].join(" ").split(/\s+/).filter(Boolean);

/** The dp of the first class `<prefix>-N`, on Tailwind's 4 dp grid. */
const spacing = (classes: string[], prefix: string) => {
  const found = classes.map((name) => new RegExp(`^${prefix}-(\\d+)$`).exec(name)).find(Boolean);
  return found ? Number(found[1]) * 4 : undefined;
};

const borderLeft = (classes: string[]) => Number(classes.map((name) => /^border-l-(\d+)$/.exec(name)).find(Boolean)?.[1] ?? 0);

const elements = (node: Node) => (node.children ?? []).filter((child): child is Node => typeof child !== "string");

const ownText = (node: Node) => (node.children ?? []).filter((child) => typeof child === "string").join("");

/** An icon is a glyph of its own font, hidden from screen readers; the app's are 24 dp. */
const isIcon = (node: Node) => node.props.importantForAccessibility === "no-hide-descendants";
const ICON = 24;

/** The width a content-sized child takes on one line. */
const contentWidth = (node: Node): number => Math.max(minWidthOf(node), naturalWidth(node));

/** The least width its style holds it to, as a press target's does. */
const minWidthOf = (node: Node) => Number(StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)?.minWidth ?? 0);

const naturalWidth = (node: Node): number => {
  if (isIcon(node)) return ICON;
  const classes = classesOf(node);
  if (node.type === "Text") return ownText(node) ? textWidth(ownText(node), classes) : 0;
  const widths = elements(node).map(contentWidth);
  if (!classes.includes("flex-row")) return Math.max(0, ...widths);
  return widths.reduce((a, b) => a + b, 0) + (spacing(classes, "gap") ?? 0) * Math.max(0, widths.length - 1);
};

/** Where every piece of text on screen goes when the screen is `screenWidth` dp wide. */
export const placedText = (screenWidth: number): PlacedText[] => {
  const found: PlacedText[] = [];
  const visit = (node: Node, left: number, width: number, testID: string | undefined, end: number) => {
    if (isIcon(node)) return;
    const classes = classesOf(node);
    const id = (node.props.testID as string | undefined) ?? testID;
    const edge = node.type !== "Text" && node.props.testID !== undefined ? left + width : end;
    const padding = spacing(classes, "px") ?? spacing(classes, "p") ?? 0;
    // The indent of a group, as a Superset's: its border (in dp, not steps of the grid) and the padding beside it.
    const before = (spacing(classes, "pl") ?? padding) + borderLeft(classes);
    const start = left + before;
    const inner = width - before - padding;
    if (node.type === "Text") {
      const shown = ownText(node);
      if (shown) {
        const needs = Math.max(...shown.split(/\s+/).map((word) => textWidth(word, classes)));
        found.push({ shown, testID: id, left: start, width: inner, line: textWidth(shown, classes), needs, end });
      }
      return;
    }
    const children = elements(node);
    if (!classes.includes("flex-row") || classes.includes("flex-wrap")) {
      for (const child of children) visit(child, start, inner, id, edge);
      return;
    }
    const gap = spacing(classes, "gap") ?? 0;
    const sizes = children.map((child) =>
      classesOf(child).includes("flex-1") ? null : (spacing(classesOf(child), "w") ?? contentWidth(child)),
    );
    const taken = sizes.reduce<number>((a, b) => a + (b ?? 0), gap * Math.max(0, children.length - 1));
    const share = (inner - taken) / Math.max(1, sizes.filter((size) => size === null).length);
    let at = start;
    for (const [i, child] of children.entries()) {
      const size = sizes[i] ?? share;
      visit(child, at, size, id, edge);
      at += size + gap;
    }
  };
  const tree = screen.toJSON() as Node | Node[] | null;
  for (const node of Array.isArray(tree) ? tree : tree ? [tree] : []) visit(node, 0, screenWidth, undefined, screenWidth);
  return found;
};
