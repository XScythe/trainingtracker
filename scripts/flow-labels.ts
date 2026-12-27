// Finds what a Maestro flow looks for that nothing in the app can show: a label renamed or removed in the source and left in
// a flow, which otherwise fails only on CI's emulator, half an hour later. src/tooling/flow-labels.test.ts runs it.
//
// It reads the text the source can put on a screen as fragments: each string literal, each fixed part of a template, each
// run of JSX text. A selector passes when fragments, names (`names`: Exercises, what the flow types), numbers and
// punctuation cover all of it, word by word, in any order. So it catches words the app no longer says, not a label whose
// words all live on elsewhere, one that this screen does not show, nor steps in the wrong order.
import ts from "typescript";

/** The keys of a command that select by text, or by `testID` for `id`. */
const SELECTS = new Set([
  "tapOn",
  "longPressOn",
  "doubleTapOn",
  "assertVisible",
  "visible",
  "element",
  "text",
  "id",
  "below",
  "above",
  "leftOf",
  "rightOf",
  "childOf",
  "containsChild",
]);

/** Every selector of a flow, at any depth. What must *not* be seen is left out: the app may rightly never say it. */
export const selectorsOf = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(selectorsOf);
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => {
    if (key === "notVisible" || key === "assertNotVisible") return [];
    return typeof value === "string" ? (SELECTS.has(key) ? [value] : []) : selectorsOf(value);
  });
};

/** What a flow types, which the app then shows. */
export const typedIn = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(typedIn);
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => (key === "inputText" ? [String(value)] : typedIn(value)));
};

/** The fragments of text in a source file. */
export const fragmentsOf = (file: string, source: string): string[] => {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    // The classes of an element are never on screen.
    if (ts.isJsxAttribute(node) && node.name.getText() === "className") return;
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) found.push(node.text);
    if (ts.isJsxText(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return found.map((text) => text.replaceAll(/\s+/g, " ").trim()).filter((text) => /\p{L}/u.test(text));
};

const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** The string literals of a Kotlin file: what the Session's notification says. */
export const kotlinFragmentsOf = (source: string): string[] =>
  [...source.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .flatMap((literal) => (literal[1] ?? "").split(/\$\{[^}]*\}|\$\w+/))
    .map((text) => text.trim());

/** Whether `piece` can be covered. `openStart`, `openEnd`: a wildcard stands there, so a fragment may be cut. */
const covers = (piece: string, known: Map<string, string[]>, openStart: boolean, openEnd: boolean): boolean => {
  const text = piece.toLowerCase();
  const reached = new Set([0]);
  for (let at = 0; at < text.length; at++) {
    if (!reached.has(at)) continue;
    const char = text[at]!;
    if (!/\p{L}/u.test(char)) {
      reached.add(at + 1);
      continue;
    }
    if (isWord(text[at - 1]) && !/\p{N}/u.test(text[at - 1]!)) continue;
    for (const fragment of known.get(char) ?? []) {
      if (text.startsWith(fragment, at) && !(isWord(text[at + fragment.length]) && isWord(fragment.at(-1))))
        reached.add(at + fragment.length);
      if (openEnd && fragment.startsWith(text.slice(at))) return true;
    }
  }
  if (reached.has(text.length)) return true;
  return openStart && [...known.values()].flat().some((fragment) => fragment.endsWith(text));
};

/** A piece of a selector as the text it matches: without the `?` of an optional letter, and with `\(` as `(`. */
const plain = (piece: string) => piece.replaceAll(/(?<!\\)\?/g, "").replaceAll(/\\(.)/g, "$1");

/** Looks for the selectors nothing in `fragments` and `names` can answer. */
export const unknownLabels = (selectors: readonly string[], fragments: readonly string[], names: readonly string[]): string[] => {
  const known = new Map<string, string[]>();
  for (const text of new Set([...fragments, ...names].map((t) => t.toLowerCase().replace(/^[^\p{L}]+/u, "")))) {
    if (text === "") continue;
    const initial = text[0]!;
    known.set(initial, [...(known.get(initial) ?? []), text]);
  }
  return [...new Set(selectors)].filter((selector) => {
    // `a|b` is seen when either is, but each is there because the app shows it at some point.
    return !selector.split("|").every((option) => {
      const pieces = option.replace(/^\(\?s\)/, "").split(/\.\*|\\d\+?/);
      return pieces.every((piece, i) => covers(plain(piece), known, i > 0, i < pieces.length - 1));
    });
  });
};
