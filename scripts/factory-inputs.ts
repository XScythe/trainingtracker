// What each factory test reads, read from the code, so a local check runs only the factory tests a change can reach
// (scripts/check.ts) and skips one whose inputs all match a run that passed (scripts/factory-tests.ts). A test reads:
// - the scripts it imports or runs, and theirs, transitively (a script's name in an import or a path);
// - every repo file or folder their string literals name: a folder stands for its whole subtree; a bare name is looked
//   for next to the script, then in each folder above it, and only then anywhere, as a file's name;
// - the npm packages they import or name ("knip"), at the version bun.lock pins;
// - GLOBAL_INPUTS (the workflows the harness loads, the agents' briefs, the factory's config, Bun's).
// Two judgements stand over the literals: app code, docs and Maestro flows are never read (NEVER_READ; tests name such
// paths only as fixtures), and a script counts only through the tests that reach it, never through a folder a literal
// names ("factory/scripts"). It errs towards running otherwise. What it cannot see is a path built from parts no literal
// names; CI runs every factory test on every pull request, so such a miss fails there, never on main.
import fs from "node:fs";
import path from "node:path";

export type Source = { file: string; source: string };

/** Every factory test reads these (the workflows the harness loads, the agents' briefs, the factory's config, Bun's). */
export const GLOBAL_INPUTS = ["factory/workflows", "factory/agents", "factory/factory.json", "bunfig.toml"];

const FACTORY_TESTS = "factory/scripts";
const SCRIPT_DIRS = ["factory/scripts", "scripts", "scripts/ci"];

const readSources = (dirs: string[], keep: (name: string) => boolean, root: string): Source[] =>
  dirs.flatMap((dir) =>
    (fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)) : [])
      .filter(keep)
      .map((f) => ({ file: `${dir}/${f}`, source: fs.readFileSync(path.join(root, dir, f), "utf8") })),
  );

export const factoryTestSources = (root = "."): Source[] => readSources([FACTORY_TESTS], (f) => f.endsWith(".test.ts"), root);
export const scriptSources = (root = "."): Source[] =>
  readSources(SCRIPT_DIRS, (f) => /\.(ts|js|sh)$/.test(f) && !f.endsWith(".test.ts"), root);

/**
 * Whether `source` imports the script `name` (any relative path) or runs it by file name. `name` is a TypeScript
 * script's file name without `.ts`, or a shell or JavaScript file's whole name.
 */
const reaches = (source: string, name: string): boolean => namePattern(name).test(source);

const patterns = new Map<string, RegExp>();
const namePattern = (name: string): RegExp => {
  let pattern = patterns.get(name);
  if (!pattern) {
    const escaped = name.replaceAll("-", "\\-").replaceAll(".", "\\.");
    pattern = /\.(sh|js)$/.test(name)
      ? new RegExp(`[/"'\`]${escaped}`)
      : new RegExp(`from ["'][./]*(?:[\\w-]+/)*${escaped}["']|[/"'\`]${escaped}\\.ts`);
    patterns.set(name, pattern);
  }
  return pattern;
};

/** A script's name as `reaches` looks for it. */
const scriptName = (file: string) => path.basename(file).replace(/\.ts$/, "");

/** `test` and every script it imports or runs, and theirs, until nothing new joins. */
const reachedSources = (test: Source, scripts: Source[]): Source[] => {
  const reached = new Map<string, Source>([[test.file, test]]);
  const queue: Source[] = [test];
  for (let from = queue.shift(); from; from = queue.shift()) {
    for (const s of direct(from, scripts)) {
      if (!reached.has(s.file)) {
        reached.set(s.file, s);
        queue.push(s);
      }
    }
  }
  return [...reached.values()];
};

/** The scripts `from` itself reaches, worked out once per source and script list. */
const edges = new WeakMap<Source[], Map<string, Source[]>>();
const direct = (from: Source, scripts: Source[]): Source[] => {
  const forScripts = edges.get(scripts) ?? edges.set(scripts, new Map()).get(scripts);
  const key = `${from.file}\0${from.source}`;
  let found = forScripts?.get(key);
  if (!found) {
    found = scripts.filter((s) => s.file !== from.file && reaches(from.source, scriptName(s.file)));
    forScripts?.set(key, found);
  }
  return found;
};

/** The string literals of `source`: quoted strings, and the static parts of template literals. */
export const literals = (source: string): string[] => {
  const found: string[] = [];
  for (const m of source.matchAll(/"((?:[^"\\\n]|\\.){1,200})"|'((?:[^'\\\n]|\\.){1,200})'|`((?:[^`\\]|\\.){1,400})`/g)) {
    const text = m[1] ?? m[2] ?? m[3] ?? "";
    for (const part of text.split(/\$\{[^}]*\}/)) found.push(part);
  }
  return found;
};

/** The repository's files, and the folders that hold them, with an index by base name. */
export type RepoIndex = { files: Set<string>; dirs: Set<string>; byName: Map<string, string[]>; bySuffix: Map<string, string[]> };

export const repoIndex = (files: string[]): RepoIndex => {
  const dirs = new Set<string>();
  for (const f of files) {
    const parts = f.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  const byName = new Map<string, string[]>();
  const bySuffix = new Map<string, string[]>();
  const add = (index: Map<string, string[]>, key: string, p: string) => {
    const list = index.get(key);
    if (list) list.push(p);
    else index.set(key, [p]);
  };
  for (const p of [...files, ...dirs]) {
    add(byName, path.posix.basename(p), p);
    const parts = p.split("/");
    // Every tail of two or more segments: "workflows/x.ts" finds factory/workflows/x.ts.
    for (let i = 1; i < parts.length - 1; i++) add(bySuffix, parts.slice(i).join("/"), p);
  }
  return { files: new Set(files), dirs, byName, bySuffix };
};

/** The repo paths (files and folders) a literal in `from` names; none for a literal that is not a path. */
export const pathsNamed = (literal: string, from: string, repo: RepoIndex): string[] => {
  // A glob names the folder before its first wildcard.
  const text = literal.split(/[*?[{]/)[0] ?? "";
  if (/\s/.test(text) || text.startsWith("-")) return [];
  const clean = text.replace(/^(\.\.?\/)+/, "").replace(/\/+$/, "");
  if (clean.length < 2) return [];
  const known = (p: string) => repo.files.has(p) || repo.dirs.has(p);
  if (!clean.includes("/")) {
    // A bare name is most often joined onto a folder the code knows (its own, the factory's, the repo's): the nearest
    // such match wins, and only a name none of them holds is looked for anywhere.
    for (let dir = path.posix.dirname(from); ; dir = path.posix.dirname(dir)) {
      const near = dir === "." ? clean : `${dir}/${clean}`;
      if (known(near)) return [near];
      if (dir === ".") break;
    }
    // Anywhere, only files: bare words ("main", "android", "expo") name branches and platforms far more often than
    // folders deep in the tree.
    return (repo.byName.get(clean) ?? []).filter((p) => repo.files.has(p));
  }
  const named = new Set<string>();
  if (known(clean)) named.add(clean);
  const relative = path.posix.normalize(path.posix.join(path.posix.dirname(from), text));
  if (known(relative)) named.add(relative);
  for (const p of repo.bySuffix.get(clean) ?? []) named.add(p);
  return [...named];
};

/** The npm packages a source imports (`from "effect/Schema"` is `effect`) or names as a string ("knip"). */
export const packagesUsed = (source: string, dependencies: Set<string>): string[] => {
  const used = new Set<string>();
  for (const m of source.matchAll(/from ["']([^./"'][^"']*)["']|import\(["']([^./"'][^"']*)["']\)/g)) {
    const spec = m[1] ?? m[2] ?? "";
    if (/^(node|bun):/.test(spec) || spec === "bun" || !/^(@[\w.-]+\/)?[\w.-]+(\/[\w./-]*)?$/.test(spec)) continue;
    const parts = spec.split("/");
    used.add(spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? spec));
  }
  for (const literal of literals(source)) if (dependencies.has(literal)) used.add(literal);
  return [...used];
};

/** What one factory test reads: repo paths (a folder stands for everything under it) and npm packages. */
type TestInputs = { paths: string[]; packages: string[] };

const testInputs = (
  test: Source,
  scripts: Source[],
  repo: RepoIndex,
  dependencies: Set<string>,
  reached: Source[] = reachedSources(test, scripts),
): TestInputs => {
  const paths = new Set<string>(GLOBAL_INPUTS);
  const packages = new Set<string>();
  for (const s of reached) {
    paths.add(s.file);
    for (const p of namedBy(s, repo)) paths.add(p);
    for (const p of packagesUsed(s.source, dependencies)) packages.add(p);
  }
  return { paths: [...paths].sort(), packages: [...packages].sort() };
};

/** The repo paths a source's literals name, worked out once per source and index. */
const named = new WeakMap<RepoIndex, Map<string, string[]>>();
const namedBy = (s: Source, repo: RepoIndex): string[] => {
  const forRepo = named.get(repo) ?? named.set(repo, new Map()).get(repo);
  const key = `${s.file}\0${s.source}`;
  let paths = forRepo?.get(key);
  if (!paths) {
    paths = [...new Set(literals(s.source).flatMap((literal) => pathsNamed(literal, s.file, repo)))];
    forRepo?.set(key, paths);
  }
  return paths;
};

/** Whether a touched path is one of `inputs`, or lies under one of its folders. */
const reads = (inputs: TestInputs, touched: string): boolean => inputs.paths.some((p) => touched === p || touched.startsWith(`${p}/`));

/** The version bun.lock pins for each package it lists: `"name": ["name@version", …`. */
export const lockedVersions = (lock: string): Map<string, string> => {
  const versions = new Map<string, string>();
  for (const m of lock.matchAll(/^\s*"((?:@[^"/]+\/)?[^"@/]+)": \["\1@([^"]+)"/gm)) versions.set(m[1] ?? "", m[2] ?? "");
  return versions;
};

/** The packages whose pinned version differs between two bun.lock texts, or that only one of them pins. */
export const changedPackages = (before: string, after: string): Set<string> => {
  const a = lockedVersions(before);
  const b = lockedVersions(after);
  return new Set([...new Set([...a.keys(), ...b.keys()])].filter((name) => a.get(name) !== b.get(name)));
};

/** The dependency names package.json declares. */
export const declaredDependencies = (packageJson: string): Set<string> => {
  const pkg = JSON.parse(packageJson) as Record<string, Record<string, string> | undefined>;
  return new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
};

/** Paths no factory test reads: app code, its tests and assets, docs and Maestro flows (the schema is a factory input). */
const NEVER_READ = /^(app|tests|assets|docs|\.maestro)\/|^src\/(?!data\/schema\.ts$)|\.md$/;
/** A script the factory tests reach by name: what `reachedSources` follows. */
const SCRIPT = /^(factory\/scripts|scripts|scripts\/ci)\/[^/]+\.(ts|js|sh)$/;

const isGlobal = (p: string) => GLOBAL_INPUTS.some((g) => p === g || p.startsWith(`${g}/`));

/** One factory test with what it reads: the scripts it reaches (and their sources), and its other inputs. */
export type FactoryTest = { file: string; scripts: Set<string>; sources: string[]; inputs: TestInputs };

export const analyseFactoryTests = (tests: Source[], scripts: Source[], repo: RepoIndex, dependencies: Set<string>): FactoryTest[] =>
  tests.map((t) => {
    const reached = reachedSources(t, scripts);
    return {
      file: t.file,
      scripts: new Set(reached.map((s) => s.file)),
      sources: reached.map((s) => s.source),
      inputs: testInputs(t, scripts, repo, dependencies, reached),
    };
  });

/** Whether a change to `touched` can change what `test` does. `packages` are those whose bun.lock version changed. */
const touches = (test: FactoryTest, touched: string, packages: Set<string>): boolean => {
  if (isGlobal(touched)) return true;
  if (touched === "bun.lock") return test.inputs.packages.some((p) => packages.has(p));
  // A deleted or renamed script is in no source list: what still names it reaches it.
  if (SCRIPT.test(touched)) return test.scripts.has(touched) || test.sources.some((s) => reaches(s, scriptName(touched)));
  if (NEVER_READ.test(touched)) return false;
  return reads(test.inputs, touched);
};

/** The factory tests a change set reaches. */
export const affectedTests = (tests: FactoryTest[], touched: string[], packages: Set<string>): string[] =>
  tests.filter((t) => touched.some((p) => touches(t, p, packages))).map((t) => t.file);

/**
 * The files whose content decides a test's result, of `files` (every file in the working tree): what `touches` would
 * count, so a pass recorded under them holds exactly as long as no change would select the test.
 */
export const keyFiles = (test: FactoryTest, files: string[]): string[] =>
  files
    .filter((f) =>
      SCRIPT.test(f) ? test.scripts.has(f) : isGlobal(f) || (!NEVER_READ.test(f) && f !== "bun.lock" && reads(test.inputs, f)),
    )
    .sort();
