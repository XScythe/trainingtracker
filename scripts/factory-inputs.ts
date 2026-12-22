// What decides a factory test's result, so a local check runs only the factory tests a change reaches and skips one
// that already passed with the same inputs (scripts/factory-tests.ts).
//
// A test listed in factory/test-inputs.json runs in a copy of the repository that holds its inputs and nothing else:
// itself, the paths its entry `reads` (a folder stands for everything under it), GLOBAL_INPUTS, every GOVERNING file, the
// NAMED_INPUTS a file among them names,
// and every file those import. The copy is built from the blobs its key is made of, it tracks the same files as the
// real checkout, and it is compared with the same selection at the merge base. So a file outside the list cannot have
// decided a recorded pass: the test does not find it. `"names": true` also puts every other file there, empty, for a
// test that asks which files the repository holds.
// The copy does not reproduce what the index holds for a file, HEAD, refs or history: a test that reads one of those
// (`"live": true`), or that the list does not name, runs in the real checkout on every run and is never skipped.
//
// Outside this: node_modules (linked into the copy; bun.lock and package.json's local dependencies stand for it), the machine (tools,
// environment variables, HOME, .git/info/exclude), ignored files, and a test that passes when a file it looks for is
// missing, which its entry has to list.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { mainBase, scratchObjects } from "./check";

export type Declared = { reads?: string[]; names?: boolean; live?: boolean };
export const TABLE = "factory/test-inputs.json";

/** Inputs of every listed test. */
const GLOBAL_INPUTS = [TABLE, "bun.lock", "scripts/factory-inputs.ts", "scripts/factory-tests.ts"];

/**
 * Inputs of every listed test that reaches a file naming them, whether or not its entry lists them: scripts build these
 * paths from parts and tests check whatever they find there, so a missing one could go unnoticed.
 */
const NAMED_INPUTS: [string, RegExp][] = [
  ["factory/factory.json", /factory\.json/],
  ["factory/workflows", /factory\/workflows|["'`]workflows["'`](?!:)|trainingtracker-factory/],
  ["factory/agents", /factory\/agents|["'`]agents["'`]|agent\.md/],
];

/** Files that change what Git or Bun make of other files, wherever they sit: inputs of every listed test. */
const GOVERNING = /(^|\/)(\.gitignore|\.gitattributes|package\.json|tsconfig\.json|bunfig\.toml)$/;

/**
 * What package.json installs from the repository itself (`file:`, `link:`, patches): inputs of every listed test, as
 * bun.lock names them but does not hash them.
 */
const localDependencies = (root: string): string[] => {
  const file = path.join(root, "package.json");
  if (!fs.existsSync(file)) return [];
  const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, Record<string, unknown> | undefined>;
  const specs = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "overrides", "resolutions"].flatMap((of) =>
    Object.values(manifest[of] ?? {}),
  );
  return [
    ...specs.flatMap((spec) => (typeof spec === "string" ? (/^(?:file|link):(.+)/.exec(spec)?.[1] ?? []) : [])),
    ...Object.values(manifest.patchedDependencies ?? {}).map(String),
  ].map((p) => path.posix.normalize(p));
};

/** Part of every key: a change to how keys are made, or to what a pass means, starts over. */
const KEY_VERSION = "4";

/**
 * One path of a tree: its mode and blob (none when Git tracks it and the working tree lacks it), and whether Git tracks
 * it (an untracked file is not in `git ls-files`).
 */
type Entry = { mode: string; blob: string; tracked: boolean };
export type Listing = Map<string, Entry>;

export const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env, input?: string): string => {
  const r = spawnSync("git", args, { cwd, env, input, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr || r.error?.message}`);
  return r.stdout;
};

/** `git ls-files -s -z` and `git ls-tree -r -z` records: "<mode> [type] <blob> [stage]\t<path>". */
const records = (output: string): [string, string, string][] =>
  output
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf("\t");
      const [mode = "", second = "", third = ""] = record.slice(0, tab).split(" ");
      return [mode, second === "blob" ? third : second, record.slice(tab + 1)];
    });

/**
 * The working tree (tracked and untracked, not ignored) with what the index tracks, and the environment whose Git reads
 * its blobs, which the copies of the tests are built from. Both the index and the blobs Git does not have yet go under
 * `scratch`, so the real index and object database are untouched.
 */
export const workingListing = (root: string, scratch: string): { listing: Listing; env: NodeJS.ProcessEnv } => {
  const index = git(root, ["rev-parse", "--path-format=absolute", "--git-path", "index"]).trim();
  const copy = path.join(scratch, "index");
  // With its times: Git compares a file's time with the index's to tell whether to read the file again.
  if (fs.existsSync(index)) fs.cpSync(index, copy, { preserveTimestamps: true });
  const env = scratchObjects(root, scratch, { ...process.env, GIT_INDEX_FILE: copy });
  git(root, ["add", "-A"], env);
  const tracked = new Set(git(root, ["ls-files", "-z"]).split("\0").filter(Boolean));
  const listing: Listing = new Map(
    records(git(root, ["ls-files", "-s", "-z"], env)).map(([mode, blob, file]) => [file, { mode, blob, tracked: tracked.has(file) }]),
  );
  for (const file of tracked) if (!listing.has(file)) listing.set(file, { mode: "", blob: "", tracked: true });
  return { listing, env };
};

/** The tree at the merge base with origin/main; null when there is none, or Git cannot list it. */
export const baseListing = (root: string): Listing | null => {
  const base = mainBase(root);
  if (!base) return null;
  try {
    return new Map(records(git(root, ["ls-tree", "-r", "-z", base])).map(([mode, blob, file]) => [file, { mode, blob, tracked: true }]));
  } catch {
    return null;
  }
};

const CODE = /\.[cm]?[jt]sx?$/;
/** What can name an input: code, and the shell scripts tests run. */
const SCRIPT = /\.(?:[cm]?[jt]sx?|sh)$/;
const RESOLVED_AS = ["", ".ts", ".tsx", ".js", ".json", "/index.ts", "/index.tsx", "/index.js"];

/** Every path a relative import of `file` may resolve to: one that appears or disappears changes what is imported. */
const imported = (file: string, source: string): string[] => {
  const loader = file.endsWith("x") ? "tsx" : /\.[cm]?ts$/.test(file) ? "ts" : "js";
  let imports: { path: string }[] = [];
  try {
    // Static and dynamic imports, re-exports and `require` calls with a literal path.
    imports = new Bun.Transpiler({ loader }).scanImports(source);
  } catch {
    return []; // not code Bun can read; the test that loads it finds its imports missing from the copy
  }
  return imports
    .filter((i) => i.path.startsWith("."))
    .flatMap((i) => RESOLVED_AS.map((end) => path.posix.join(path.posix.dirname(file), i.path) + end));
};

/** Which paths are inputs of `test`: what its entry reads, GLOBAL_INPUTS, what those files import, and the NAMED_INPUTS any of them names. */
export const inputsOf = (test: string, declared: Declared, now: Listing, root: string): ((file: string) => boolean) => {
  const roots = [test, ...(declared.reads ?? []), ...GLOBAL_INPUTS, ...localDependencies(root)].map((r) => r.replace(/\/+$/, ""));
  const listed = (file: string) => GOVERNING.test(file) || roots.some((r) => file === r || file.startsWith(`${r}/`));
  const found = new Set<string>();
  const queue = [...now.keys()].filter(listed);
  const unnamed = new Map(NAMED_INPUTS);
  for (let file = queue.pop(); file; file = queue.pop()) {
    // Regular files the working tree has: not a link, a submodule, or a tracked path that is now missing or a folder.
    if (!SCRIPT.test(file) || !now.get(file)?.mode.startsWith("100")) continue;
    const { imports, source } = scan(root, file);
    for (const [input, names] of unnamed) {
      // The runner names them for every test's sake, not for this one's.
      if (GLOBAL_INPUTS.includes(file) || !names.test(source)) continue;
      unnamed.delete(input);
      roots.push(input);
      queue.push(...[...now.keys()].filter((f) => f === input || f.startsWith(`${input}/`)));
    }
    for (const candidate of imports) {
      if (found.has(candidate) || listed(candidate)) continue;
      found.add(candidate);
      if (now.has(candidate)) queue.push(candidate);
    }
  }
  return (file) => listed(file) || found.has(file);
};

type Scan = { imports: string[]; source: string };
const scanned = new Map<string, Scan>();
const scan = (root: string, file: string): Scan => {
  const key = path.join(root, file);
  let found = scanned.get(key);
  if (!found) {
    const source = fs.existsSync(key) ? fs.readFileSync(key, "utf8") : "";
    found = { imports: CODE.test(file) ? imported(file, source) : [], source };
    scanned.set(key, found);
  }
  return found;
};

/**
 * What a test's copy of `listing` holds, one line a file: an input's mode and content, and with `names` whether every
 * other file is there; each with whether Git tracks it.
 */
export const copyState = (listing: Listing, isInput: (file: string) => boolean, names: boolean): string =>
  [...listing]
    .flatMap(([file, { mode, blob, tracked }]) => {
      if (isInput(file)) return [`${file}\0${mode} ${blob} ${tracked}`];
      return names ? [`${file}\0${blob !== ""} ${tracked}`] : [];
    })
    .sort()
    .join("\n");

/** The key a pass of `test` is recorded under. */
export const passKey = (test: string, state: string, bun = process.versions.bun ?? ""): string =>
  new Bun.CryptoHasher("sha256").update(`${KEY_VERSION}\0${bun}\0${test}\0${state}`).digest("hex").slice(0, 40);

/** factory/test-inputs.json; none when the repository has none, so that every test runs in the checkout. */
export const declaredInputs = (root: string): Record<string, Declared> => {
  const file = path.join(root, TABLE);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, Declared>) : {};
};
