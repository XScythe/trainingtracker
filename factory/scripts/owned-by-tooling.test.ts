import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { checkEnv, fullChecks } from "../../scripts/check";
import { gitleaksScope } from "../../scripts/guards";
import { schemaDifferences, schemaFromJournal } from "../../scripts/migration-schema";
import { checkWorkflowSource } from "./check-workflows";
import { runGuards } from "./repo-guards";
import { loadWorkflowFile, registrationProblems } from "./workflow-load";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const json = <T>(file: string): T => JSON.parse(read(file)) as T;
const scratch = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/** The `## Owned by tooling` section of CODING_STANDARDS.md, up to the next `## ` heading. */
const ownedSection = (): string => {
  const text = read("CODING_STANDARDS.md");
  const match = text.match(/^## Owned by tooling\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  if (!match?.[1]) throw new Error("CODING_STANDARDS.md has no `## Owned by tooling` section");
  return match[1];
};

type Row = { check: string; runs: string; owns: string; notOwned: string };

/** The table's body rows, e.g. "| `lint` | `oxlint` | ... | ... |". */
const tableRows = (section: string): Row[] =>
  section
    .split("\n")
    .filter((line) => /^\|\s*`/.test(line))
    .map((line) => {
      const cells = line
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());
      if (cells.length !== 4) throw new Error(`row needs 4 cells (Check, Runs, Owns, Does not own): ${line}`);
      const [check, runs, owns, notOwned] = cells as [string, string, string, string];
      return { check: check.replaceAll("`", ""), runs, owns, notOwned };
    });

/**
 * What a row must say. `owns` phrases belong in its Owns cell and not in its Does not own cell; `notOwned` the other way
 * round. Each phrase comes from the tool's configuration, or from running the tool on a probe input and seeing whether it
 * fails: a probe the tool catches is owned, one it lets through is not.
 */
type Claims = { owns: string[]; notOwned: string[] };

const claim = (owned: boolean, phrase: string): Claims => (owned ? { owns: [phrase], notOwned: [] } : { owns: [], notOwned: [phrase] });
const merge = (...all: Claims[]): Claims => ({ owns: all.flatMap((c) => c.owns), notOwned: all.flatMap((c) => c.notOwned) });
const ticked = (items: string[]) => items.map((i) => `\`${i}\``);

const lintClaims = (): Claims => {
  type Oxlintrc = {
    categories: Record<string, string>;
    rules: Record<string, string>;
    ignorePatterns: string[];
    overrides: { files: string[]; rules: Record<string, unknown> }[];
  };
  const config = json<Oxlintrc>(".oxlintrc.json");
  const level = (name: string) => config.rules[name];
  const rules = Object.keys(config.rules);
  const fromConfig: Claims = {
    owns: [
      ...ticked(Object.keys(config.categories).filter((c) => config.categories[c] === "error")),
      ...ticked(rules.filter((r) => level(r) === "error")),
      ...ticked(config.overrides.flatMap((o) => o.files)),
      ...ticked(config.overrides.flatMap((o) => Object.keys(o.rules))),
    ],
    notOwned: [...ticked(rules.filter((r) => level(r) === "off")), ...ticked(config.ignorePatterns)],
  };

  // Run oxlint, type-aware, with the real domain override and switch rule over probe lines in src/domain/.
  const probes: [code: string, phrase: string][] = [
    ['import { a } from "react";', "static imports"],
    ['export { b } from "expo-router";', "re-exports"],
    ['export const c = () => import("expo-sqlite");', "dynamic `import()`"],
    ['import { d } from "../db";', "a `data`, `db` or `database` segment"],
    ['export const e = require("react-native");', "`require()`"],
    ['import { f } from "@react-navigation/native";', "`@react-navigation/native`"],
    ['import { g } from "../storage/db-client";', "`../storage/db-client`"],
    ['export const h = (k: "a" | "b") => { switch (k) { case "a": return 1; } return [a, d, f, g]; };', "a `switch` over a union"],
    ['export const i = (s: string) => { switch (s) { case "a": return 1; } return 0; };', "a `switch` over `string`"],
  ];
  const dir = scratch("lint-probe-");
  try {
    fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
    const probeConfig = {
      plugins: ["typescript"],
      categories: {},
      rules: { "typescript/switch-exhaustiveness-check": "error" },
      overrides: config.overrides,
    };
    fs.writeFileSync(path.join(dir, ".oxlintrc.json"), JSON.stringify(probeConfig));
    fs.writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true }, include: ["src"] }));
    fs.mkdirSync(path.join(dir, "src/domain"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/domain/probe.ts"), probes.map(([code]) => code).join("\n") + "\n");
    const r = spawnSync(path.join(root, "node_modules/.bin/oxlint"), ["--type-aware", "-f", "unix", "src"], { cwd: dir, encoding: "utf8" });
    const flagged = new Set([...r.stdout.matchAll(/probe\.ts:(\d+):/g)].map((m) => Number(m[1])));
    if (flagged.size === 0) throw new Error(`the lint probe flagged nothing; oxlint said:\n${r.stdout}${r.stderr}`);
    return merge(fromConfig, ...probes.map(([, phrase], i) => claim(flagged.has(i + 1), phrase)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const typecheckClaims = (): Claims => {
  type Tsconfig = { compilerOptions: { strict?: boolean }; exclude?: string[] };
  const projects = [...read("package.json").matchAll(/bun check --no-script(?: -p ([^\s"]+))?/g)].map((m) => m[1] ?? "tsconfig.json");
  expect(projects).toEqual(["tsconfig.json", "factory/tsconfig.json"]);
  const configs = projects.map((p) => ({ dir: path.posix.dirname(p), config: json<Tsconfig>(p) }));
  const projectDirs = configs.map((c) => c.dir).filter((d) => d !== ".");
  const excluded = configs.flatMap(({ dir, config }) =>
    (config.exclude ?? [])
      .map((e) => path.posix.join(dir, e))
      .filter((e) => e !== "node_modules" && !projectDirs.includes(e))
      .map((e) => `\`${e}/\``),
  );
  return { owns: configs.every((c) => c.config.compilerOptions.strict) ? ["`strict`"] : [], notOwned: excluded };
};

const knipClaims = async (): Promise<Claims> => {
  type KnipConfig = {
    include?: string[];
    exclude?: string[];
    includeEntryExports?: boolean;
    ignoreDependencies: string[];
    ignoreBinaries: string[];
  };
  const loaded = (await import(path.join(root, "knip.jsonc"))) as { default?: KnipConfig } & KnipConfig;
  const config = loaded.default ?? loaded;
  const knip = path.join(root, "node_modules/knip/dist");
  const { ISSUE_TYPE_TITLE } = (await import(path.join(knip, "constants.js"))) as { ISSUE_TYPE_TITLE: Record<string, string> };
  const { getIncludedIssueTypes } = (await import(path.join(knip, "util/get-included-issue-types.js"))) as {
    getIncludedIssueTypes: (o: { include: string[]; exclude: string[] }) => Record<string, boolean>;
  };
  const enabled = getIncludedIssueTypes({ include: config.include ?? [], exclude: config.exclude ?? [] });
  const titles = (on: boolean) => Object.keys(enabled).flatMap((t) => (enabled[t] === on ? [ISSUE_TYPE_TITLE[t].toLowerCase()] : []));
  return {
    owns: [...titles(true), ...(config.includeEntryExports ? ["entry files' exports"] : [])],
    notOwned: [...titles(false), ...ticked(config.ignoreDependencies), ...ticked(config.ignoreBinaries)],
  };
};

const formatClaims = (): Claims => {
  const { fmt } = Bun.TOML.parse(read("bunfig.toml")) as { fmt: { printWidth: number; ignorePatterns: string[] } };
  const format = (source: string) =>
    spawnSync("bun", ["fmt", "--stdin-filepath=probe.ts"], { cwd: root, input: source, encoding: "utf8" }).stdout.split("\n");
  const fits = (source: string) => format(source).every((line) => line.length <= fmt.printWidth);
  const numbers = Array.from({ length: 20 }, (_, i) => 1_000_000_000 + i).join(", ");
  return merge(
    { owns: [`\`printWidth = ${fmt.printWidth}\``], notOwned: ticked(fmt.ignorePatterns) },
    claim(fits(`export const a = [${numbers}];\n`), "wherever the formatter can"),
    claim(fits(`export const s = "${"x".repeat(fmt.printWidth + 40)}";\n`), "long strings"),
  );
};

const trackedFiles = (): string[] =>
  spawnSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", env: checkEnv() }).stdout.split("\0").filter(Boolean);
const matches = (globs: string[], file: string) => globs.some((g) => new Bun.Glob(g).match(file));

const metricPhrase = { lines: "line", branches: "branch", functions: "function", statements: "statement" } as const;
type Metric = keyof typeof metricPhrase;
const missingMetrics = (thresholds: Record<string, number>[]): string[] =>
  (Object.keys(metricPhrase) as Metric[]).filter((m) => thresholds.every((t) => t[m] === undefined)).map((m) => metricPhrase[m]);
const gate = (thresholds: Record<string, number>) =>
  Object.entries(thresholds)
    .map(([metric, value]) => `${value}% ${metric}`)
    .join(", ");

const vitestClaims = async (): Promise<Claims> => {
  type Coverage = { include: string[]; exclude?: string[]; perFile?: boolean; thresholds: Record<string, Record<string, number>> };
  const { default: config } = (await import(path.join(root, "vitest.config.mts"))) as {
    default: { test: { include: string[]; coverage: Coverage } };
  };
  const { include, coverage } = config.test;
  const thresholds = Object.values(coverage.thresholds);
  // Tracked files the coverage globs name but its excludes drop: the row must not count them as measured.
  const tracked = trackedFiles();
  const dropped = (coverage.exclude ?? []).filter((g) => tracked.some((f) => matches(coverage.include, f) && matches([g], f)));
  return {
    owns: [
      ...ticked(include),
      ...ticked(coverage.include),
      ...Object.entries(coverage.thresholds).map(([glob, t]) => `\`${glob}\`: ${gate(t)}`),
    ],
    notOwned: [
      ...missingMetrics(thresholds),
      ...(coverage.perFile ? [] : ["per-file"]),
      ...(coverage.include.some((g) => g.includes("tsx")) ? [] : ["`.tsx` files"]),
      ...dropped.map((g) => `coverage of the files its \`coverage.exclude\` drops: \`${g}\``),
    ],
  };
};

const jestClaims = async (): Promise<Claims> => {
  type JestConfig = { testMatch: string[]; collectCoverageFrom: string[]; coverageThreshold: Record<string, Record<string, number>> };
  const config = (await import(path.join(root, "jest.config.js"))) as { default: JestConfig };
  const { testMatch, collectCoverageFrom, coverageThreshold } = config.default;
  const paths = Object.keys(coverageThreshold).filter((k) => k !== "global");
  const rest = collectCoverageFrom.filter((g) => !paths.some((p) => `./${g}`.startsWith(p)));
  const gates = Object.entries(coverageThreshold).map(([key, t]) =>
    key === "global" ? `the rest (${ticked(rest).join(", ")}): ${gate(t)}` : `\`${key}\`: ${gate(t)}`,
  );
  // Jest never measures its own test files; any tracked test under a coverage glob would be a file the gates skip.
  const tests = testMatch.map((m) => m.replace("<rootDir>/", ""));
  const skipped = trackedFiles().filter((f) => matches(collectCoverageFrom, f) && matches(tests, f));
  return {
    owns: [...ticked(tests), ...gates],
    notOwned: [...missingMetrics(Object.values(coverageThreshold)), "per-file", ...ticked(skipped)],
  };
};

const factoryClaims = async (): Promise<Claims> => {
  const file = (body: string) => `const { workflow, step, agent, ask, Tick } = T3;\n${body}`;
  const run = (body: string) => file(`workflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {\n${body}\n}));\n`);
  const caught = (source: string) => checkWorkflowSource(source).length > 0;
  const probes: [source: string, phrase: string][] = [
    [run('  yield* step("x", {}, a);\n  yield* step("x", {}, b);'), "on different lines"],
    [run('  yield* step(`x-${n}`, {}, a);\n  yield* agent("x-1", {});'), "template-literal names"],
    [file('workflow("a", { version: 1, triggers: [daily("03:30")] }, f);\n'), "is taken from T3"],
    ['const { workflow, nope } = T3;\nworkflow("a", { version: 1 }, f);\n', "every name taken exists"],
    [file('const { nope } = T3;\nworkflow("a", { version: 1 }, f);\n'), "a second `const { … } = T3`"],
    [run('  const name = "x";\n  yield* step(name, {}, a);\n  yield* step(name, {}, b);'), "names built from variables"],
    [run('  yield* step("x-" + n, {}, a);\n  yield* step("x-1", {}, b);'), "concatenation"],
    [run('  yield* T3.step("x", {}, a);\n  yield* T3.step("x", {}, b);'), "`T3.`-qualified calls"],
    [run('  yield* step("x", {}, a); yield* step("x", {}, b);'), "two calls on one line"],
    [
      file(
        'const h = () => step("x", {}, a);\nworkflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {\n  yield* h();\n  yield* h();\n}));\n',
      ),
      "the same helper called twice",
    ],
    [
      'const { workflow, Tick } = T3;\nworkflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {\n  yield* [1].map(step);\n}));\n',
      "used as a value",
    ],
    [
      'const { workflow, Tick } = T3;\nconst g = () => { const step = 1; return step; };\nworkflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {\n  yield* step("x", {}, a);\n}));\n',
      "shadowed anywhere in the file",
    ],
    // The scan is regular expressions over the text: a call is only seen when spelled `name(` with a literal right after.
    [run('  yield* step ("x", {}, a);\n  yield* step ("x", {}, b);'), "whitespace before the call's `(`"],
    [run('  yield* step\n    ("x", {}, a);\n  yield* step("x", {}, b);'), "a line break before the call's `(`"],
    [run('  yield* step?.("x", {}, a);\n  yield* step?.("x", {}, b);'), "optional calls"],
    [run('  yield* step<number>("x", {}, a);\n  yield* step<number>("x", {}, b);'), "type arguments"],
    // Collisions are found by reading `${…}` as one or more characters and sampling it as `1`.
    [run("  yield* step(`x-${n}`, {}, a);\n  yield* step(`${m}-1`, {}, b);"), "a template that matches the other's sample"],
    [run("  yield* step(`a-${x}`, {}, a);\n  yield* step(`${y}-b`, {}, b);"), "templates whose fixed parts overlap"],
    [run('  yield* step(`x${y}`, {}, a);\n  yield* step("x", {}, b);'), "an interpolation that may be empty"],
    [run('  yield* step("\\x61", {}, a);\n  yield* step("a", {}, b);'), "escape sequences"],
    [run("  yield* step(`${a}`, {}, a);\n  yield* step(`${b}`, {}, b);"), "two names that are only interpolations"],
    // More spellings the call pattern requires `name(` plus a literal for.
    [run('  yield* step/* c */("x", {}, a);\n  yield* step/* c */("x", {}, b);'), "a comment before the call's `(`"],
    [run('  yield* step(\n    "x", {}, a);\n  yield* step(  "x", {}, b);'), "only whitespace"],
    [run('  yield* step(\n    // c\n    "x", {}, a);\n  yield* step("x", {}, b);'), "whole-line `//` comments"],
    [run('  yield* step(/* c */ "x", {}, a);\n  yield* step(/* c */ "x", {}, b);'), "a block comment between the `(` and the name"],
    [
      run('  yield* step( // c\n    "x", {}, a);\n  yield* step( // c\n    "x", {}, b);'),
      "a trailing `//` comment between the `(` and the name",
    ],
    [run('  yield* (step)("x", {}, a);\n  yield* (step)("x", {}, b);'), "a parenthesised callee"],
  ];

  // Reachability: a helper is a top-level statement whose first line declares its name. Every declaration form a helper
  // can take, each holding a `step("x")` that collides with the workflow's own when the scan reaches it.
  const helper = (declaration: string, use = "h()") =>
    file(
      `${declaration}\nworkflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {\n  yield* step("x", {}, a);\n  yield* ${use};\n}));\n`,
    );
  const body = (keyword: string) => `${keyword} {\n  return step("x", {}, b);\n}`;
  const helpers: [source: string, phrase: string][] = [
    [helper('const h = () => step("x", {}, b);'), "`const h =`"],
    [helper('let h = () => step("x", {}, b);'), "`let h =`"],
    [helper(body("function h()")), "`function h(`"],
    [helper('export const h = () => step("x", {}, b);'), "`export const h =`"],
    [helper('export let h = () => step("x", {}, b);'), "`export let h =`"],
    [helper(body("export function h()")), "`export function h(`"],
    [helper('const o = {\n  h: () => step("x", {}, b),\n};', "o.h()"), "an object helper's methods"],
    [helper('var h = () => step("x", {}, b);'), "`var h =`"],
    [helper(body("function* h()")), "`function* h(`"],
    [helper(body("async function h()")), "`async function h(`"],
    [helper(body("async function* h()")), "`async function* h(`"],
    [helper(body("export async function h()")), "`export async function h(`"],
    [helper(body("export default function h()")), "`export default function h(`"],
    [helper(`class C {\n  static h() {\n    return step("x", {}, b);\n  }\n}`, "C.h()"), "a `class`'s static methods"],
  ];

  // Taking from T3: a lowercase T3 name counts as used when the text has it as `name(` or `name.member(`.
  const untaken = (use: string) =>
    `const { workflow, Tick } = T3;\nworkflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {\n  yield* ${use};\n}));\n`;
  const uses: [source: string, phrase: string][] = [
    [untaken('step("x", {}, a)'), "`name(`"],
    [untaken('step.try("x", {}, a)'), "`name.member(`"],
    ['const { workflow } = T3;\nworkflow("a", { version: 1, payload: Tick }, f);\n', "a capitalised one used anywhere"],
    [untaken('step ("x", {}, a)'), "`name (`"],
    [untaken('step /* c */ ("x", {}, a)'), "`name /* … */ (`"],
    [untaken('step?.("x", {}, a)'), "`name?.(`"],
    [untaken('step<number>("x", {}, a)'), "`name<T>(`"],
    [untaken('step\n    ("x", {}, a)'), "a line break between a T3 name and its `(`"],
    [untaken('(step)("x", {}, a)'), "`(name)(`"],
  ];

  // Loading registers workflows against stub globals and never runs a body, so a body that would throw still loads.
  const dir = scratch("workflow-load-probe-");
  try {
    const workflow = path.join(dir, "probe.ts");
    fs.writeFileSync(workflow, 'T3.workflow("probe", { version: 1 }, () => { throw new Error("body ran"); });\n');
    const loaded = await loadWorkflowFile(workflow);
    const twice = registrationProblems([...loaded, ...loaded]).length > 0;
    const staleTriggers =
      registrationProblems([
        { name: "p", version: 1, triggers: 1 },
        { name: "p", version: 2, triggers: 1 },
      ]).length > 0;
    return merge(
      claim(loaded.length === 0, "whether workflow bodies behave"),
      claim(twice, "registers each workflow version once"),
      claim(staleTriggers, "triggers only on the newest version"),
      ...[...probes, ...helpers, ...uses].map(([source, phrase]) => claim(caught(source), phrase)),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const migrationsClaims = (): Claims => {
  const dirs: string[] = [];
  const schema = (sql: string) => {
    const dir = scratch("migration-probe-");
    dirs.push(dir);
    fs.mkdirSync(path.join(dir, "meta"));
    fs.writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify({ entries: [{ idx: 0, tag: "0000_probe" }] }));
    fs.writeFileSync(path.join(dir, "0000_probe.sql"), sql);
    fs.writeFileSync(path.join(dir, "migrations.js"), "import m0000 from './0000_probe.sql';\nexport default { migrations: { m0000 } };\n");
    return schemaFromJournal(dir);
  };
  const parent = "CREATE TABLE p (id integer PRIMARY KEY);\n";
  const t = (columns: string, options = "") => `${parent}CREATE TABLE t (${columns})${options};`;
  // [declared schema, what the committed migrations produce, phrase]
  const probes: [string, string, string][] = [
    [t("a integer"), t("a integer NOT NULL"), "`NOT NULL`"],
    [t("a integer DEFAULT 1"), t("a integer DEFAULT 2"), "defaults"],
    [t("a integer CHECK (a > 0)"), t("a integer CHECK (a > 1)"), "`CHECK` constraints"],
    [t("a text COLLATE NOCASE"), t("a text COLLATE RTRIM"), "collations"],
    [t("a integer"), t("a integer UNIQUE"), "`UNIQUE`"],
    [t("a integer, b integer AS (a + 1) VIRTUAL"), t("a integer, b integer AS (a + 1) STORED"), "generated-column kind"],
    [t("a integer, b integer AS (a + 1)"), t("a integer, b integer AS (a + 2)"), "generated-column expressions"],
    [t("a integer, b text"), t("b text, a integer"), "column order"],
    [t("a integer"), t("a integer", " STRICT"), "`STRICT`"],
    [t("a text PRIMARY KEY NOT NULL"), t("a text PRIMARY KEY NOT NULL", " WITHOUT ROWID"), "`WITHOUT ROWID`"],
    [t("a integer REFERENCES p(id)"), t("a integer REFERENCES p(id) DEFERRABLE INITIALLY DEFERRED"), "deferrable foreign keys"],
    [t("a integer UNIQUE"), t("a integer UNIQUE ON CONFLICT REPLACE"), "`ON CONFLICT` clauses"],
    [t("a text DEFAULT 'x y'"), t("a text DEFAULT 'x  y'"), "whitespace in a default's string literal"],
    // Index, view and trigger SQL and `CHECK` text are compared with every whitespace run collapsed to one space.
    [
      `${t("a integer")}\nCREATE INDEX i ON t(a) WHERE a > 0;`,
      `${t("a integer")}\nCREATE INDEX i ON t(a) WHERE a > 1;`,
      "index definitions",
    ],
    [
      `${t("a integer")}\nCREATE VIEW v AS SELECT a FROM t;`,
      `${t("a integer")}\nCREATE VIEW v AS SELECT a + 1 AS a FROM t;`,
      "view definitions",
    ],
    [
      `${t("a integer")}\nCREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END;`,
      `${t("a integer")}\nCREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 2; END;`,
      "trigger definitions",
    ],
    [t("a text CHECK (a <> 'x y')"), t("a text CHECK (a <> 'x  y')"), "in a `CHECK` body"],
    [
      `${t("a text")}\nCREATE INDEX i ON t(a) WHERE a <> 'x y';`,
      `${t("a text")}\nCREATE INDEX i ON t(a) WHERE a <> 'x  y';`,
      "partial-index `WHERE` clauses",
    ],
    [`${t("a text")}\nCREATE VIEW v AS SELECT 'x y' AS c;`, `${t("a text")}\nCREATE VIEW v AS SELECT 'x  y' AS c;`, "view bodies"],
    [
      `${t("a text")}\nCREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 'x y'; END;`,
      `${t("a text")}\nCREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 'x  y'; END;`,
      "trigger bodies",
    ],
    [
      `${t("a text")}\nCREATE VIEW v AS SELECT a AS "x y" FROM t;`,
      `${t("a text")}\nCREATE VIEW v AS SELECT a AS "x  y" FROM t;`,
      "quoted identifiers",
    ],
    [t("a text CHECK (a <> ')' AND a <> 'b')"), t("a text CHECK (a <> ')' AND a <> 'c')"), "after a `)` inside a string literal"],
  ];
  // Foreign keys: one probe per column SQLite's `foreign_key_list` pragma reports, each changing only that field.
  const parents = "CREATE TABLE p (id integer PRIMARY KEY, x integer, y integer);\nCREATE TABLE q (x integer);\n";
  const fk = (definitions: string) => `${parents}CREATE TABLE t (a integer, b integer, ${definitions});`;
  const fkFields: Record<string, [declared: string, applied: string, phrase: string]> = {
    id: [
      fk("FOREIGN KEY (a, b) REFERENCES p(x, y)"),
      fk("FOREIGN KEY (a) REFERENCES p(x), FOREIGN KEY (b) REFERENCES p(y)"),
      "which columns form one composite foreign key",
    ],
    seq: [
      fk("FOREIGN KEY (a, b) REFERENCES p(x, y)"),
      fk("FOREIGN KEY (b, a) REFERENCES p(y, x)"),
      "column order within a composite foreign key",
    ],
    table: [fk("FOREIGN KEY (a) REFERENCES p(x)"), fk("FOREIGN KEY (a) REFERENCES q(x)"), "target table"],
    from: [fk("FOREIGN KEY (a) REFERENCES p(x)"), fk("FOREIGN KEY (b) REFERENCES p(x)"), "referencing column"],
    to: [fk("FOREIGN KEY (a) REFERENCES p(x)"), fk("FOREIGN KEY (a) REFERENCES p(y)"), "target column"],
    on_update: [fk("FOREIGN KEY (a) REFERENCES p(x)"), fk("FOREIGN KEY (a) REFERENCES p(x) ON UPDATE CASCADE"), "`ON UPDATE`"],
    on_delete: [fk("FOREIGN KEY (a) REFERENCES p(x)"), fk("FOREIGN KEY (a) REFERENCES p(x) ON DELETE CASCADE"), "`ON DELETE`"],
    match: [fk("FOREIGN KEY (a) REFERENCES p(x)"), fk("FOREIGN KEY (a) REFERENCES p(x) MATCH FULL"), "foreign-key `MATCH`"],
  };
  const engine = new Database(":memory:");
  try {
    engine.exec(fk("FOREIGN KEY (a) REFERENCES p(x)"));
    const reported = Object.keys((engine.query("pragma foreign_key_list(t)").all() as Record<string, unknown>[])[0] ?? {});
    if (reported.toSorted().join() !== Object.keys(fkFields).toSorted().join()) {
      throw new Error(`foreign_key_list reports ${reported.join(", ")}; give each column one probe in fkFields`);
    }
  } finally {
    engine.close();
  }
  probes.push(
    ...Object.values(fkFields),
    // Lines are compared as sets, so a repeated foreign key adds nothing to compare.
    [
      fk("FOREIGN KEY (a) REFERENCES p(x)"),
      fk("FOREIGN KEY (a) REFERENCES p(x), FOREIGN KEY (a) REFERENCES p(x)"),
      "the same foreign key declared twice",
    ],
  );
  try {
    return merge(
      ...probes.map(([declared, applied, phrase]) => claim(schemaDifferences(schema(declared), schema(applied)).length > 0, phrase)),
    );
  } finally {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  }
};

const expoDepsClaims = async (): Promise<Claims> => {
  const known = json<Record<string, string>>("node_modules/expo/bundledNativeModules.json");
  const pkg = json<{ dependencies: Record<string, string>; expo?: { install?: { exclude?: string[] } } }>("package.json");
  const unknown = Object.keys(pkg.dependencies).find((d) => !(d in known));
  if (!unknown) throw new Error("every dependency has an Expo version; pick another example for the expo-deps row");
  // The function `expo install --check` decides each known package with (the `expo` binary runs this hoisted @expo/cli).
  const validator = path.join(root, "node_modules/@expo/cli/build/src/start/doctor/dependencies/validateDependenciesVersions.js");
  const { isDependencyVersionIncorrect: incorrect } = (await import(validator)) as {
    isDependencyVersionIncorrect: (name: string, actual: string, expected: string) => boolean;
  };
  return merge(
    { owns: ["`expo/bundledNativeModules.json`"], notOwned: [`\`${unknown}\``, ...ticked(pkg.expo?.install?.exclude ?? [])] },
    claim(incorrect("expo-sqlite", "17.0.0", "~16.0.8") && !incorrect("expo-sqlite", "16.0.9", "~16.0.8"), "satisfies Expo's range"),
    claim(incorrect("expo", "58.1.0", "58.1.1"), "no older than Expo's version"),
    claim(incorrect("expo", "58.1.2", "58.1.1"), "a newer `expo` patch"),
    claim(incorrect("expo", "58.2.0", "~58.1.1"), "a newer `expo` minor"),
    claim(incorrect("expo", "59.0.0", "~58.1.1"), "a newer `expo` major"),
  );
};

const bundleClaims = (): Claims => {
  const platform = /"--platform",\s*"(\w+)"/.exec(read("scripts/check-bundle.ts"))?.[1];
  return { owns: [`\`expo export --platform ${platform}\``], notOwned: ["iOS and web bundles", "bundle size"] };
};

type Placed = { path: string; bytes?: number; text?: string; as: "committed" | "staged" | "untracked" };

/** Runs repo-guards' `runGuards`, as `bun run check` does, over a scratch Git repository holding `files`; returns its problems. */
const guardsOver = (files: Placed[], allow: string[] = [], ignore: string[] = []): string[] => {
  const dir = scratch("guards-probe-");
  // The fixture's own Git reads no developer setup: no global or system config (signing, hooksPath, templateDir), no
  // GIT_* variable (template directory, injected config), and commits skip hooks and signing outright.
  const env: Record<string, string | undefined> = { ...checkEnv(), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
  for (const name of Object.keys(env))
    if (name.startsWith("GIT_") && !["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"].includes(name)) delete env[name];
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  };
  const commit = (...args: string[]) =>
    git("-c", "user.name=probe", "-c", "user.email=probe@example.invalid", "commit", "-q", "--no-verify", "--no-gpg-sign", ...args);
  const put = (file: string, body: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  };
  try {
    git("init", "-q", "--template=");
    commit("--allow-empty", "-m", "root");
    put("factory/repo-guards.json", JSON.stringify({ sizeAllowlist: allow.map((p) => ({ path: p, reason: "probe" })) }));
    put(".gitignore", ignore.join("\n") + "\n");
    git("add", "factory/repo-guards.json", ".gitignore");
    for (const as of ["committed", "staged", "untracked"] as const) {
      const placed = files.filter((f) => f.as === as);
      for (const f of placed) put(f.path, f.text ?? Buffer.alloc(f.bytes ?? 1));
      if (as !== "untracked" && placed.length > 0) git("add", ...placed.map((f) => f.path));
      if (as === "committed") commit("-m", "probe");
    }
    return runGuards(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const guardsClaims = (): Claims => {
  const maxText = Number(/const MAX_TEXT = ([\d_]+)/.exec(read("factory/scripts/repo-guards.ts"))?.[1]?.replaceAll("_", ""));
  const guards = read("scripts/guards.ts");

  // One repository holds every file-kind probe, staged; a probe is caught when a problem names its path.
  const kinds: [file: string, text: string | undefined, phrase: string][] = [
    ...["xlsx", "xls", "csv", "tsv", "ods", "numbers"].map((ext): [string, undefined, string] => [
      `data/sets.${ext}`,
      undefined,
      `\`.${ext}\``,
    ]),
    ["a/backup.json", '{"backupVersion":1}', "`backupVersion`"],
    ["b/backup.json", '{"setLogs":[]}', "`setLogs`"],
    ["c/backup.json", '{"workouts":[]}', "under other keys"],
    ["d/backup.json", '{"data":{"backupVersion":1}}', "nested"],
    ["e/backup.jsonc", '{"backupVersion":1}', "`.jsonc`"],
    ["tests/fixtures/sets.csv", undefined, "only with a `synthetic-` name"],
    ["tests/fixtures/synthetic-real-person.csv", undefined, "whether a `synthetic-` file's content is synthetic"],
  ];
  const kindProblems = guardsOver([
    ...kinds.map(([file, text]) => ({ path: file, text: text ?? "x", as: "staged" as const })),
    { path: "docs/tests/fixtures/synthetic-sets.csv", text: "x", as: "staged" },
    { path: "docs/fixtures/synthetic-sets.csv", text: "x", as: "staged" },
  ]);
  const flagged = (file: string) => kindProblems.some((p) => p.startsWith(`${file} `));

  const MB = 1_000_000;
  const allowed = ["assets/a.bin", "assets/b.bin"];
  const caught = (files: Placed[], allow: string[] = [], ignore: string[] = []) => guardsOver(files, allow, ignore).length > 0;
  const local = gitleaksScope(false, {}, () => true);
  return merge(
    ...kinds.map(([file, , phrase]) => claim(flagged(file), phrase)),
    claim(!flagged("docs/tests/fixtures/synthetic-sets.csv") && flagged("docs/fixtures/synthetic-sets.csv"), "anywhere in the path"),
    claim(caught([{ path: "sets.csv", as: "untracked" }]), "untracked files Git does not ignore"),
    claim(caught([{ path: "exports/sets.csv", as: "untracked" }], [], ["exports/"]), "files Git ignores"),
    claim(
      caught([{ path: "a.bin", bytes: MB + 1, as: "staged" }]) && !caught([{ path: "a.bin", bytes: MB, as: "staged" }]),
      "over 1,000,000 bytes",
    ),
    claim(caught([{ path: "assets/a.bin", bytes: 30 * MB + 1, as: "staged" }], allowed), "summed per set"),
    claim(
      caught(
        [
          { path: "assets/a.bin", bytes: 20 * MB, as: "staged" },
          { path: "assets/b.bin", bytes: 15 * MB, as: "untracked" },
        ],
        allowed,
      ),
      "staged and unstaged `assets/` files together",
    ),
    { owns: [], notOwned: [`\`.json\` files over ${maxText / MB} MB`] },
    claim(local.join(" ").includes("origin/main..HEAD"), "`origin/main..HEAD` when"),
    claim(gitleaksScope(false, {}, () => false).length === 0, "otherwise all history"),
    claim(gitleaksScope(false, { CI: "1" }, () => true).length === 0, "all history in CI"),
    claim(local.includes("--staged") || local.includes("--no-git"), "secrets in uncommitted changes"),
    guards.includes('"--offline"')
      ? { owns: ["zizmor's offline audits"], notOwned: ["zizmor's online audits"] }
      : { owns: ["zizmor's audits"], notOwned: [] },
  );
};

const claimsFor: Record<string, () => Claims | Promise<Claims>> = {
  lint: lintClaims,
  typecheck: typecheckClaims,
  knip: knipClaims,
  format: formatClaims,
  vitest: vitestClaims,
  jest: jestClaims,
  factory: factoryClaims,
  migrations: migrationsClaims,
  "expo-deps": expoDepsClaims,
  bundle: bundleClaims,
  guards: guardsClaims,
};

/** The shell command a check runs: `bun run <script> ...args` resolved through package.json. */
const resolvedCommand = (command: string[]): string => {
  const { scripts } = json<{ scripts: Record<string, string> }>("package.json");
  const [, , name, ...args] = command;
  const script = command[0] === "bun" && command[1] === "run" && name ? scripts[name] : undefined;
  return script ? [script, ...args].join(" ") : [name, ...args].join(" ");
};

describe("CODING_STANDARDS.md Owned by tooling", () => {
  test("lists exactly the checks `bun run check` runs, once each", () => {
    const listed = tableRows(ownedSection()).map((r) => r.check);
    expect(listed.toSorted()).toEqual(fullChecks.map((c) => c.name).toSorted());
    expect(new Set(listed).size).toBe(listed.length);
    expect(Object.keys(claimsFor).toSorted()).toEqual(listed.toSorted());
  });

  test.each(fullChecks.map((c) => [c.name, c.command] as const))("the %s row names the command the check runs", (name, command) => {
    const row = tableRows(ownedSection()).find((r) => r.check === name);
    expect(row?.runs).toContain(`\`${resolvedCommand(command)}\``);
  });

  test("a check script `bun run check` does not run is named under Does not own", () => {
    const { scripts } = json<{ scripts: Record<string, string> }>("package.json");
    const run = fullChecks.map((c) => resolvedCommand(c.command)).join(" ");
    const skipped = Object.keys(scripts).filter((s) => s.startsWith("check:") && s !== "check:quick" && !run.includes(scripts[s]));
    const notOwned = tableRows(ownedSection())
      .map((r) => r.notOwned)
      .join(" ");
    expect(skipped.filter((s) => !notOwned.includes(`\`${s}\``))).toEqual([]);
  });

  test.each(Object.keys(claimsFor))(
    "the %s row claims what its tool enforces and disclaims what it lets through",
    async (name) => {
      const row = tableRows(ownedSection()).find((r) => r.check === name);
      if (!row) throw new Error(`no ${name} row`);
      const { owns, notOwned } = await claimsFor[name]();
      const has = (cell: string, phrase: string) => cell.toLowerCase().includes(phrase.toLowerCase());
      expect({
        missingFromOwns: owns.filter((p) => !has(row.owns, p)),
        ownedButDisclaimed: owns.filter((p) => has(row.notOwned, p)),
        missingFromDoesNotOwn: notOwned.filter((p) => !has(row.notOwned, p)),
        disclaimedButClaimed: notOwned.filter((p) => has(row.owns, p)),
      }).toEqual({ missingFromOwns: [], ownedButDisclaimed: [], missingFromDoesNotOwn: [], disclaimedButClaimed: [] });
    },
    60_000,
  );
});

describe("the guards probe repository", () => {
  // A developer's own Git setup must not stop the scratch repository from committing before runGuards runs.
  type Hostile = { config: string; template: string; hooks: string };
  const setups: [string, (h: Hostile) => Record<string, string>][] = [
    ["a global config that signs commits and runs a rejecting hook", (h) => ({ GIT_CONFIG_GLOBAL: h.config })],
    ["a system config that does the same", (h) => ({ GIT_CONFIG_SYSTEM: h.config })],
    ["a template directory with a rejecting hook", (h) => ({ GIT_TEMPLATE_DIR: h.template })],
    [
      "config injected through the environment",
      (h) => ({
        GIT_CONFIG_COUNT: "2",
        GIT_CONFIG_KEY_0: "commit.gpgsign",
        GIT_CONFIG_VALUE_0: "true",
        GIT_CONFIG_KEY_1: "core.hooksPath",
        GIT_CONFIG_VALUE_1: h.hooks,
      }),
    ],
  ];
  test.each(setups)("commits despite %s", (_, vars) => {
    const dir = scratch("hostile-git-");
    const hooks = path.join(dir, "hooks");
    const template = path.join(dir, "template");
    const config = path.join(dir, "config");
    fs.mkdirSync(hooks);
    for (const hook of ["pre-commit", "prepare-commit-msg", "commit-msg"]) {
      fs.writeFileSync(path.join(hooks, hook), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    }
    fs.cpSync(hooks, path.join(template, "hooks"), { recursive: true });
    const signer = path.join(dir, "no-signer");
    fs.writeFileSync(
      config,
      `[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = ${signer}\n[core]\n\thooksPath = ${hooks}\n[init]\n\ttemplateDir = ${template}\n`,
    );
    const env = vars({ config, template, hooks });
    const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    try {
      const problems = guardsOver([
        { path: "kept.txt", text: "x", as: "committed" },
        { path: "sets.csv", text: "x", as: "staged" },
      ]);
      expect(problems.map((p) => p.split(" ")[0])).toEqual(["sets.csv"]);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("agent briefs", () => {
  test("the reviewer never reports what a row owns and still judges what it does not own", () => {
    const brief = read("factory/agents/reviewer/agent.md");
    expect(brief).toMatch(/Owned by tooling/);
    expect(brief).toContain("**Owns**");
    expect(brief).toContain("**Does not own**");
  });

  test.each(["implementer", "rework", "rework-human", "rework-light"])(
    "the %s brief runs check:quick while working and check before pushing",
    (agent) => {
      const brief = read(`factory/agents/${agent}/agent.md`);
      expect(brief).toContain("`bun run check:quick`");
      expect(brief).toContain("`bun run check`");
    },
  );
});
