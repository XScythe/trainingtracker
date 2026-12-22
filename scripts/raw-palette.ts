// Part of `bun run guards`: screens use the semantic color tokens (docs/design/style-guide.md), never Tailwind's palette.
// Reads every script file in app/ and src/components/ (not src/components/ui/) with the TypeScript parser, so classes are
// found in strings and template literals and never in comments. A file listed in src/theme/raw-palette-allowlist.json,
// with a reason, is one not yet restyled.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const require = createRequire(import.meta.url);
const SCANNED = ["app", "src/components"];
const EXEMPT = "src/components/ui/";
const ALLOWLIST = "src/theme/raw-palette-allowlist.json";

const HUES =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";

/**
 * The color utilities (`bg`, `border-x`, `ripple`, `thumb`…), as Tailwind itself lists them: every class of its default
 * palette that ends in `-white`, under NativeWind's preset for the phone and for the web. `tint` is not one of them.
 */
const colorUtilities = (): string[] => {
  const config = require("../tailwind.config.js");
  const { colors: _tokens, ...theme } = config.theme;
  const resolveConfig = require("tailwindcss/resolveConfig");
  const { createContext } = require("tailwindcss/lib/lib/setupContextUtils");
  const utilities = new Set(["tint"]);
  const before = process.env.NATIVEWIND_OS;
  try {
    // The preset picks its utilities by this variable.
    for (const platform of ["android", "web"]) {
      process.env.NATIVEWIND_OS = platform;
      for (const name of createContext(resolveConfig({ ...config, theme })).getClassList() as string[]) {
        if (name.endsWith("-white")) utilities.add(name.slice(0, -"-white".length));
      }
    }
  } finally {
    if (before === undefined) delete process.env.NATIVEWIND_OS;
    else process.env.NATIVEWIND_OS = before;
  }
  return [...utilities];
};

// A palette color (`gray-600`, `white`) or a color written out (`[#fff]`, `[rgb(…)]`), with an optional opacity.
const rawColor = (): RegExp =>
  new RegExp(`^!?(?:${colorUtilities().join("|")})-(?:white|black|(?:${HUES})-\\d{2,3}|\\[(?:#|rgb|hsl)[^\\]]*\\])(?:/[\\w.\\[\\]%]+)?$`);
let pattern: RegExp | undefined;

/** Whether one class, with any variants (`active:`, `dark:`), names a raw color. */
const isRawColorClass = (name: string): boolean => (pattern ??= rawColor()).test(name.slice(name.lastIndexOf(":") + 1));

/** The raw color classes a source file writes, with their 1-based lines. */
export const rawColorClasses = (file: string, source: string): { name: string; line: number }[] => {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: { name: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      for (const name of node.text.split(/\s+/)) if (isRawColorClass(name)) found.push({ name, line });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
};

/** What the guard refuses in the checkout at `root`, one line each. */
export const rawPaletteProblems = (root: string): string[] => {
  const listPath = path.join(root, ALLOWLIST);
  const allowlist = (fs.existsSync(listPath) ? JSON.parse(fs.readFileSync(listPath, "utf8")) : []) as { path: string; reason: string }[];
  const problems = allowlist.filter((e) => !e.reason?.trim()).map((e) => `${ALLOWLIST}: the entry ${e.path} needs a reason`);
  const allowed = new Set(allowlist.map((e) => e.path));
  const files = SCANNED.filter((dir) => fs.existsSync(path.join(root, dir))).flatMap((dir) =>
    fs.readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" }).map((f) => path.posix.join(dir, f.replaceAll("\\", "/"))),
  );
  for (const file of files.sort()) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || file.startsWith(EXEMPT) || allowed.has(file)) continue;
    for (const { name, line } of rawColorClasses(file, fs.readFileSync(path.join(root, file), "utf8"))) {
      problems.push(`${file}:${line} raw color class \`${name}\`: use a semantic token or a primitive (docs/design/style-guide.md)`);
    }
  }
  return problems;
};

if (import.meta.main) {
  const problems = rawPaletteProblems(process.cwd());
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }
}
