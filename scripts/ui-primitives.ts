// Part of `bun run guards`: screens compose the primitives in src/components/ui/ (docs/design/style-guide.md) instead of
// styling their own copy of a control. Reads every script file in app/ and src/components/ (not src/components/ui/) with
// the TypeScript parser and rejects a react-native import of a control a primitive replaces. `Text` and `View` stay
// allowed: the guide styles them with its type and layout classes. A file listed in
// src/theme/ui-primitives-allowlist.json, with a reason, is one not yet restyled.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const SCANNED = ["app", "src/components"];
const EXEMPT = "src/components/ui/";
const ALLOWLIST = "src/theme/ui-primitives-allowlist.json";

/** Each react-native control a screen may not import, with the primitives that replace it. */
const REPLACED: Record<string, string> = {
  Button: "Button",
  Pressable: "Button, ListRow or Chip",
  TextInput: "TextField or NumberField",
  TouchableHighlight: "Button, ListRow or Chip",
  TouchableNativeFeedback: "Button, ListRow or Chip",
  TouchableOpacity: "Button, ListRow or Chip",
  TouchableWithoutFeedback: "Button, ListRow or Chip",
};

/** The replaced controls a source file imports from react-native, with their 1-based lines. Type-only imports don't count. */
export const replacedControls = (file: string, source: string): { name: string; line: number }[] => {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: { name: string; line: number }[] = [];
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== "react-native" || statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const name = (element.propertyName ?? element.name).text;
      if (element.isTypeOnly || !Object.hasOwn(REPLACED, name)) continue;
      found.push({ name, line: sf.getLineAndCharacterOfPosition(element.getStart(sf)).line + 1 });
    }
  }
  return found;
};

const uiPrimitiveProblems = (root: string): string[] => {
  const listPath = path.join(root, ALLOWLIST);
  const allowlist = (fs.existsSync(listPath) ? JSON.parse(fs.readFileSync(listPath, "utf8")) : []) as { path: string; reason: string }[];
  const problems = allowlist.filter((e) => !e.reason?.trim()).map((e) => `${ALLOWLIST}: the entry ${e.path} needs a reason`);
  const allowed = new Set(allowlist.map((e) => e.path));
  const files = SCANNED.filter((dir) => fs.existsSync(path.join(root, dir))).flatMap((dir) =>
    fs.readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" }).map((f) => path.posix.join(dir, f.replaceAll("\\", "/"))),
  );
  for (const file of files.sort()) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || /\.test\.[jt]sx?$/.test(file) || file.startsWith(EXEMPT) || allowed.has(file)) continue;
    for (const { name, line } of replacedControls(file, fs.readFileSync(path.join(root, file), "utf8"))) {
      problems.push(`${file}:${line} react-native \`${name}\`: use ${REPLACED[name]} from src/components/ui/ (docs/design/style-guide.md)`);
    }
  }
  return problems;
};

if (import.meta.main) {
  const problems = uiPrimitiveProblems(process.cwd());
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }
}
