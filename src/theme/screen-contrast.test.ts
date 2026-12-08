import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allows, isLarge, tokenOf } from "./allowed-pairs";

// The text of every screen and component outside the primitives (tests/ui-contrast.test.tsx renders those), read from
// the source: each `Text` and `TextInput` under every combination of the conditions that pick its classes or its
// ancestors'. A background is the nearest one in the same file, else `bg`. Text that names no color is the platform's
// and is not measured, except on a filled box. Nor is anything a color prop draws.

const root = path.resolve(__dirname, "../..");

type Choices = Map<string, boolean>;

/** The classes an expression gives once each condition is decided. Throws on a shape it cannot read. */
const classesOf = (node: ts.Expression, choices: Choices, conditions: Set<string>): string => {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return classesOf(node.expression, choices, conditions);
  if (ts.isConditionalExpression(node)) {
    const condition = node.condition.getText();
    conditions.add(condition);
    return classesOf(choices.get(condition) ? node.whenTrue : node.whenFalse, choices, conditions);
  }
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (all, span) => `${all}${classesOf(span.expression, choices, conditions)}${span.literal.text}`,
      node.head.text,
    );
  }
  throw new Error(`cannot read the classes \`${node.getText()}\`: write them as literals or conditions`);
};

type Element = ts.JsxElement | ts.JsxSelfClosingElement;
const opening = (element: Element) => (ts.isJsxElement(element) ? element.openingElement : element);

const attributeClasses = (element: Element, choices: Choices, conditions: Set<string>): string[] =>
  opening(element).attributes.properties.flatMap((attribute) => {
    if (!ts.isJsxAttribute(attribute) || !/className$/i.test(attribute.name.getText())) return [];
    const value = attribute.initializer;
    const expression = value && ts.isJsxExpression(value) ? value.expression : value;
    return expression ? classesOf(expression, choices, conditions).split(/\s+/).filter(Boolean) : [];
  });

type Drawn = { line: number; color: string | undefined; background: string; large: boolean };

/** What one `Text` is drawn in under `choices`; `chain` runs from the outermost element to the `Text` itself. */
const draw = (chain: Element[], choices: Choices, conditions: Set<string>): Omit<Drawn, "line"> => {
  let background = "bg";
  let textClasses: string[] = [];
  for (const element of chain) {
    const classes = attributeClasses(element, choices, conditions);
    background = tokenOf(classes, "bg") ?? background;
    // Only text passes its color and font on to the text inside it.
    if (/^Text(Input)?$/.test(opening(element).tagName.getText())) textClasses = [...classes, ...textClasses];
  }
  return { color: tokenOf(textClasses, "text"), background, large: isLarge(textClasses) };
};

const drawnText = (file: string, source: string): Drawn[] => {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: Drawn[] = [];
  const visit = (node: ts.Node, chain: Element[]) => {
    const element = ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) ? node : undefined;
    const next = element ? [...chain, element] : chain;
    if (element && /^Text(Input)?$/.test(opening(element).tagName.getText())) {
      const line = sf.getLineAndCharacterOfPosition(element.getStart(sf)).line + 1;
      const conditions = new Set<string>();
      // A first pass finds the conditions; deciding one may uncover another.
      for (let known = -1; known !== conditions.size;) {
        known = conditions.size;
        const names = [...conditions];
        for (let bits = 0; bits < 2 ** names.length; bits += 1) {
          draw(next, new Map(names.map((name, i) => [name, Boolean(bits & (1 << i))])), conditions);
        }
      }
      const names = [...conditions];
      for (let bits = 0; bits < 2 ** names.length; bits += 1) {
        found.push({ line, ...draw(next, new Map(names.map((name, i) => [name, Boolean(bits & (1 << i))])), conditions) });
      }
    }
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(sf, []);
  return found;
};

const problems = (file: string, source: string): string[] => [
  ...new Set(
    drawnText(file, source).flatMap(({ line, color, background, large }) => {
      if (color === undefined) return background === "bg" ? [] : [`${file}:${line} text with no color on ${background}`];
      return allows(color, background, large) ? [] : [`${file}:${line} ${color} on ${background} is not an allowed pair`];
    }),
  ),
];

const files = ["app", "src/components"].flatMap((dir) =>
  fs
    .readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .map((file) => path.posix.join(dir, file))
    .filter((file) => file.endsWith(".tsx") && !file.startsWith("src/components/ui/")),
);
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("text outside the primitives", () => {
  it("is drawn only in pairs the style guide allows, in every state", () => {
    expect(files.flatMap((file) => problems(file, read(file)))).toEqual([]);
  });

  it("is read in both states of a choice, a disabled action and a disabled submit", () => {
    const drawn = (file: string) => [...new Set(drawnText(file, read(file)).map((t) => `${t.color} on ${t.background}`))].sort();
    expect(drawn("src/components/Choice.tsx")).toEqual(["bg on info", "text on bg"]);
    expect(drawn("src/components/Action.tsx")).toHaveLength(2);
    expect(drawn("src/components/ProgramForm.tsx").length).toBeGreaterThan(1);
  });
});

describe("the check on screen source", () => {
  const view = (body: string) => `export const A = ({ on, off }) => (${body});`;

  it.each([
    ["a subtle label chosen by a condition", '<Text className={off ? "text-text-subtle" : "text-text"}>x</Text>'],
    [
      "a fill and a label chosen apart",
      '<View className={on ? "bg-black" : ""}><Text className={off ? "text-white" : "text-black"} /></View>',
    ],
    ["a label with no color on a filled box", '<Pressable className="bg-black"><Text>x</Text></Pressable>'],
    ["a color inherited by a nested Text", '<Text className="text-white"><Text>x</Text></Text>'],
    ["a color in a template", '<Text className={`mt-2 ${on ? "text-text-subtle" : ""}`}>x</Text>'],
    ["a condition inside another", '<Text className={on ? (off ? "text-gray-800" : "text-white") : "text-black"}>x</Text>'],
    ["a TextInput", '<TextInput className="text-white" />'],
  ])("refuses %s", (_, body) => {
    expect(problems("a.tsx", view(body))).not.toEqual([]);
  });

  it("passes a fill and a label chosen together", () => {
    const body = '<View className={on ? "bg-black" : "border"}><Text className={on ? "text-white" : "text-black"} /></View>';
    expect(problems("a.tsx", view(body))).toEqual([]);
  });

  it("does not skip classes it cannot read", () => {
    expect(() => problems("a.tsx", view("<Text className={look.label}>x</Text>"))).toThrow("cannot read");
  });
});
