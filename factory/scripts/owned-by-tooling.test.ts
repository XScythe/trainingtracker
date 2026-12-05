import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { fullChecks } from "../../scripts/check";
import { gitleaksScope } from "../../scripts/guards";
import { schemaDifferences, schemaFromJournal } from "../../scripts/migration-schema";
import { checkWorkflowSource } from "./check-workflows";
import { checkPersonalData, checkSizes } from "./repo-guards";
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

const metricPhrase = { lines: "line", branches: "branch", functions: "function", statements: "statement" } as const;
type Metric = keyof typeof metricPhrase;
const missingMetrics = (thresholds: Record<string, number>[]): string[] =>
  (Object.keys(metricPhrase) as Metric[]).filter((m) => thresholds.every((t) => t[m] === undefined)).map((m) => metricPhrase[m]);
const gate = (thresholds: Record<string, number>) =>
  Object.entries(thresholds)
    .map(([metric, value]) => `${value}% ${metric}`)
    .join(", ");

const vitestClaims = async (): Promise<Claims> => {
  type Coverage = { include: string[]; perFile?: boolean; thresholds: Record<string, Record<string, number>> };
  const { default: config } = (await import(path.join(root, "vitest.config.mts"))) as {
    default: { test: { include: string[]; coverage: Coverage } };
  };
  const { include, coverage } = config.test;
  const thresholds = Object.values(coverage.thresholds);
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
  return {
    owns: [...ticked(testMatch.map((m) => m.replace("<rootDir>/", ""))), ...gates],
    notOwned: [...missingMetrics(Object.values(coverageThreshold)), "per-file"],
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
      ...probes.map(([source, phrase]) => claim(caught(source), phrase)),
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
    [t("a integer REFERENCES p(id)"), t("a integer REFERENCES p(id) ON DELETE CASCADE"), "`ON DELETE`"],
    [t("a integer, b integer AS (a + 1) VIRTUAL"), t("a integer, b integer AS (a + 1) STORED"), "generated-column kind"],
    [t("a integer, b integer AS (a + 1)"), t("a integer, b integer AS (a + 2)"), "generated-column expressions"],
    [t("a integer, b text"), t("b text, a integer"), "column order"],
    [t("a integer"), t("a integer", " STRICT"), "`STRICT`"],
    [t("a text PRIMARY KEY NOT NULL"), t("a text PRIMARY KEY NOT NULL", " WITHOUT ROWID"), "`WITHOUT ROWID`"],
    [t("a integer REFERENCES p(id)"), t("a integer REFERENCES p(id) DEFERRABLE INITIALLY DEFERRED"), "deferrable foreign keys"],
    [t("a integer REFERENCES p(id)"), t("a integer REFERENCES p(id) MATCH FULL"), "foreign-key `MATCH`"],
    [t("a integer UNIQUE"), t("a integer UNIQUE ON CONFLICT REPLACE"), "`ON CONFLICT` clauses"],
  ];
  try {
    return merge(
      ...probes.map(([declared, applied, phrase]) => claim(schemaDifferences(schema(declared), schema(applied)).length > 0, phrase)),
    );
  } finally {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  }
};

const expoDepsClaims = (): Claims => {
  const known = json<Record<string, string>>("node_modules/expo/bundledNativeModules.json");
  const { dependencies } = json<{ dependencies: Record<string, string> }>("package.json");
  const unknown = Object.keys(dependencies).find((d) => !(d in known));
  if (!unknown) throw new Error("every dependency has an Expo version; pick another example for the expo-deps row");
  return { owns: ["`expo/bundledNativeModules.json`"], notOwned: [`\`${unknown}\``] };
};

const bundleClaims = (): Claims => {
  const platform = /"--platform",\s*"(\w+)"/.exec(read("scripts/check-bundle.ts"))?.[1];
  return { owns: [`\`expo export --platform ${platform}\``], notOwned: ["iOS and web bundles", "bundle size"] };
};

const guardsClaims = (): Claims => {
  const none = { sizeAllowlist: [] };
  const flagged = (file: string, text?: string) =>
    checkPersonalData([{ path: file, bytes: 1, ...(text ? { text: () => text } : {}) }]).length > 0;
  const maxText = Number(/const MAX_TEXT = ([\d_]+)/.exec(read("factory/scripts/repo-guards.ts"))?.[1]?.replaceAll("_", ""));
  const guards = read("scripts/guards.ts");
  const local = gitleaksScope(false, {}, () => true);
  const ci = gitleaksScope(false, { CI: "1" }, () => true);
  return merge(
    ...["xlsx", "xls", "csv", "tsv", "ods", "numbers"].map((ext) => claim(flagged(`data/sets.${ext}`), `\`.${ext}\``)),
    claim(flagged("my.json", '{"backupVersion":1}'), "`backupVersion`"),
    claim(flagged("my.json", '{"setLogs":[]}'), "`setLogs`"),
    claim(flagged("my.json", '{"workouts":[]}'), "under other keys"),
    claim(flagged("my.json", '{"data":{"backupVersion":1}}'), "nested"),
    claim(flagged("my.jsonc", '{"backupVersion":1}'), "`.jsonc`"),
    claim(flagged("tests/fixtures/sets.csv"), "only with a `synthetic-` name"),
    claim(!flagged("docs/tests/fixtures/synthetic-sets.csv") && flagged("docs/fixtures/synthetic-sets.csv"), "anywhere in the path"),
    claim(flagged("tests/fixtures/synthetic-real-person.csv"), "whether a `synthetic-` file's content is synthetic"),
    claim(
      checkSizes([{ path: "a.bin", bytes: 1_000_001 }], none).length > 0 &&
        checkSizes([{ path: "a.bin", bytes: 1_000_000 }], none).length === 0,
      "over 1,000,000 bytes",
    ),
    claim(
      checkSizes([{ path: "assets/a.png", bytes: 30_000_001 }], { sizeAllowlist: [{ path: "assets/a.png", reason: "probe" }] }).length > 0,
      "`assets/` within 30,000,000 bytes",
    ),
    { owns: [], notOwned: [`\`.json\` files over ${maxText / 1_000_000} MB`] },
    claim(local.join(" ").includes("origin/main..HEAD"), "`origin/main..HEAD`"),
    claim(ci.length === 0, "all history in CI"),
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
