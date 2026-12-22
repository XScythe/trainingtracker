// Runs a suite's test files for a local check: the ones the branch's changes reach, less each that already passed with the
// same inputs on any branch or worktree of this machine. CI runs every file, with the coverage gates, instead.
//
// A test file's inputs are itself and every file it reaches through a relative path in quotes (an import, a `require`, a
// `jest.mock`), and every SHARED file: configuration, assets, migrations, the lockfile. A file read any other way is not
// seen, so a file using READS_FILES says what it reads of the repository in a line of its own, by path or folder:
//   // test-inputs: .maestro app        (`none` when it reads only its own temporary files, or node_modules)
// A test that reaches one without that line has the whole repository as its inputs, unless the test itself has one, which
// then answers for everything it imports.
// Outside this: node_modules (bun.lock stands for it), the machine, and ignored files.
// Usage: bun scripts/reached-tests.ts <screen|unit> [--all]   TT_CHECK_NO_CACHE=1 skips none.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkEnv } from "./check";
import { baseListing, type Listing, workingListing } from "./factory-inputs";

type Outcome = { code: number; passed: string[] };
type Suite = {
  tests: RegExp;
  /** A shared config file the runner does not read. */
  unread?: string;
  /** What else decides a result: the runtime's version. */
  runtime: () => string;
  /** Runs `files`, showing their output, and names those that passed. `scratch` is a folder of its own. */
  run: (files: string[], scratch: string) => Promise<Outcome>;
};

const run = (command: string, args: string[]): Promise<number> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "inherit", env: checkEnv() });
    child.on("error", (e) => {
      console.error(String(e));
      resolve(127);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });

/** The files Jest's JSON report calls passed; none when it wrote no report. */
const jestPassed = (report: string): string[] => {
  if (!fs.existsSync(report)) return [];
  const { testResults } = JSON.parse(fs.readFileSync(report, "utf8")) as { testResults: { name: string; status: string }[] };
  return testResults
    .filter((r) => r.status === "passed")
    .map((r) => path.relative(fs.realpathSync(process.cwd()), fs.realpathSync(r.name)));
};

const SUITES: Record<string, Suite> = {
  screen: {
    tests: /^tests\/.+\.test\.tsx$/,
    unread: "bunfig.toml",
    runtime: () => `node ${spawnSync("node", ["--version"], { encoding: "utf8" }).stdout}`,
    run: async (files, scratch) => {
      const report = path.join(scratch, "jest.json");
      const code = await run("bun", ["run", "jest", "--json", `--outputFile=${report}`, "--runTestsByPath", ...files]);
      return { code, passed: code === 0 ? files : jestPassed(report) };
    },
  },
  unit: {
    tests: /^src\/.+\.test\.ts$/,
    runtime: () => `bun ${process.versions.bun}`,
    // Bun names no passed files on a failure, so a failed run records none.
    run: async (files) => {
      const code = await run("bun", ["run", "test:unit", ...files.map((f) => `./${f}`)]);
      return { code, passed: code === 0 ? files : [] };
    },
  },
};

const KEY_VERSION = "1";
const CODE = /\.[cm]?[jt]sx?$/;
/** Source files count only for the tests that reach them. */
const SOURCE = /^(app|src|tests)\/.+\.tsx?$/;
/** Files no test is configured by; one that reads them does so as READS_FILES or by a quoted path. */
const APART =
  /^(factory|docs|scripts|\.github|\.maestro|\.claude|\.opencode)\/|\.md$|^(\.oxlintrc\.json|knip\.jsonc|lefthook\.yml|stryker\.config\.json|vitest\.config\.mts)$/;
const SHARED = (file: string) => !SOURCE.test(file) && !APART.test(file);
const READS_FILES = /["'](?:node:)?(?:fs|fs\/promises|child_process)["']|\bBun\.(?:file|spawn|spawnSync|Glob|\$)/;
const RELATIVE = /(["'`])(\.{1,2}(?:\/[^"'`\n]*)?)\1/g;
/** Every ending a relative path may resolve with, Metro's platform files included. */
const RESOLVED_AS = [
  "",
  ...["", "/index"].flatMap((at) =>
    ["", ".android", ".ios", ".native", ".web"].flatMap((on) => [".ts", ".tsx", ".js", ".jsx", ".json"].map((end) => at + on + end)),
  ),
];

const DECLARES = /^\/\/ test-inputs: (.+)$/m;

/** The paths a file names, and the ones it says it reads: null when it reads files and does not say which. */
type Scan = { paths: string[]; reads: string[] | null; declared: boolean };

/** Which paths decide the result of `test`: a predicate, as a path that appears or goes away counts too. */
const inputsOf = (test: string, listing: Listing, scan: (file: string) => Scan, unread?: string): ((file: string) => boolean) => {
  const found = new Set([test]);
  const folders: string[] = [];
  const answers = scan(test).declared;
  const queue = [test];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (!CODE.test(file) || !listing.get(file)?.mode.startsWith("100")) continue;
    const { paths, reads } = scan(file);
    if (reads === null && !answers) return () => true;
    folders.push(...(reads ?? []));
    for (const candidate of paths) {
      if (found.has(candidate)) continue;
      found.add(candidate);
      if (listing.has(candidate)) queue.push(candidate);
    }
  }
  return (file) => found.has(file) || (SHARED(file) && file !== unread) || folders.some((at) => file === at || file.startsWith(`${at}/`));
};

const scanSource = (file: string, source: string): Scan => {
  const paths = [...source.matchAll(RELATIVE)].flatMap(([, , to = ""]) =>
    RESOLVED_AS.map((end) => path.posix.join(path.posix.dirname(file), to) + end),
  );
  const declared = DECLARES.exec(source)?.[1]?.trim();
  if (declared) return { paths, reads: declared === "none" ? [] : declared.split(/\s+/), declared: true };
  return { paths, reads: READS_FILES.test(source) ? null : [], declared: false };
};

/** One line for each input the tree holds. */
const stateOf = (listing: Listing, isInput: (file: string) => boolean): string =>
  [...listing]
    .filter(([file, { blob }]) => blob !== "" && isInput(file))
    .map(([file, { mode, blob }]) => `${file}\0${mode} ${blob}`)
    .sort()
    .join("\n");

const main = async (name: string, all: boolean): Promise<number> => {
  const suite = SUITES[name];
  if (!suite) {
    console.error(`reached-tests: no suite "${name}": ${Object.keys(SUITES).join(", ")}`);
    return 2;
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tt-reached-tests-"));
  try {
    const { listing } = workingListing(process.cwd(), scratch);
    const base = all ? null : baseListing(process.cwd());
    const scans = new Map<string, Scan>();
    const scan = (file: string): Scan => {
      const known = scans.get(file) ?? scanSource(file, fs.readFileSync(file, "utf8"));
      scans.set(file, known);
      return known;
    };
    const runtime = suite.runtime();
    const tests = [...listing].filter(([file, { blob }]) => blob !== "" && suite.tests.test(file)).map(([file]) => file);
    const reached = tests.flatMap((file) => {
      const isInput = inputsOf(file, listing, scan, suite.unread);
      const state = stateOf(listing, isInput);
      if (base && stateOf(base, isInput) === state) return [];
      const key = new Bun.CryptoHasher("sha256").update([KEY_VERSION, name, runtime, file, state].join("\0")).digest("hex");
      return [{ file, key: key.slice(0, 40) }];
    });
    const dir = process.env.TT_CHECK_CACHE_DIR ?? path.join(os.tmpdir(), "trainingtracker-check-cache");
    const passFile = (key: string) => path.join(dir, `${name}-${key}.ok`);
    const cached = !process.env.CI && !process.env.TT_CHECK_NO_CACHE;
    const todo = reached.filter((t) => !(cached && fs.existsSync(passFile(t.key))));
    const result: Outcome =
      todo.length > 0
        ? await suite.run(
            todo.map((t) => t.file),
            scratch,
          )
        : { code: 0, passed: [] };
    if (cached) {
      fs.mkdirSync(dir, { recursive: true });
      for (const t of todo) if (result.passed.includes(t.file)) fs.writeFileSync(passFile(t.key), "");
    }
    // A failed unit run does not say which files passed.
    const failed =
      result.code !== 0 && (result.passed.length > 0 || todo.length === 1)
        ? todo.map((t) => t.file).filter((f) => !result.passed.includes(f))
        : [];
    console.log(
      `summary: ${name} tests: ${reached.length} of ${tests.length} files reached, ${reached.length - todo.length} passed before with the same inputs, ${todo.length} ran${failed.length > 0 ? `, failed: ${failed.join(" ")}` : ""}`,
    );
    return result.code;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
};

if (import.meta.main) process.exit(await main(process.argv[2] ?? "", process.argv.includes("--all")));
