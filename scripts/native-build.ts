import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const nativeConfigFiles = (files: string[]): string[] =>
  files.filter((f) => f === "app.json" || f.startsWith("app.config.") || f.startsWith("android/") || f.startsWith("plugins/"));

const sameEntries = (a: unknown, b: unknown): boolean => {
  const entries = (map: unknown) => Object.entries((map && typeof map === "object" ? map : {}) as Record<string, unknown>);
  const left = entries(a);
  const right = entries(b);
  if (left.length !== right.length) return false;
  const rightMap = new Map(right);
  return left.every(([key, value]) => rightMap.has(key) && rightMap.get(key) === value);
};

export const dependenciesChanged = (before: string, after: string): boolean => {
  let a: Record<string, unknown>;
  let b: Record<string, unknown>;
  try {
    a = JSON.parse(before);
    b = JSON.parse(after);
  } catch {
    return before !== after;
  }
  return !sameEntries(a.dependencies, b.dependencies) || !sameEntries(a.devDependencies, b.devDependencies);
};

const gitEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"]) delete env[key];
  return env;
};
const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8", env: gitEnv() });

const changedFiles = (base: string, head: string) =>
  git("diff", "--name-only", "--no-renames", base, head).stdout.split("\n").filter(Boolean);

const show = (rev: string, file: string) => git("show", `${rev}:${file}`).stdout;

const buildSteps: [string, string[], string?][] = [
  ["bun", ["run", "expo", "prebuild", "--platform", "android", "--no-install"]],
  ["./gradlew", ["assembleRelease", "-PreactNativeArchitectures=x86_64"], "android"],
];

const option = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const ZERO_OID = /^0+$/;

export const pushedRevisions = (stdin: string): string[] => {
  const oids = stdin
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[1])
    .filter((oid): oid is string => Boolean(oid) && !ZERO_OID.test(oid));
  return [...new Set(oids)];
};

const buildRevision = (head: string, explicitBase: string | undefined): number => {
  let base = explicitBase;
  if (!base) {
    if (git("rev-parse", "--verify", "-q", "origin/main").status !== 0) return 0;
    base = git("merge-base", "origin/main", head).stdout.trim() || "origin/main";
  }
  const native = nativeConfigFiles(changedFiles(base, head));
  const depsChanged = dependenciesChanged(show(base, "package.json"), show(head, "package.json"));
  if (native.length === 0 && !depsChanged) {
    console.log(`native build skipped: no native config changed between ${base.slice(0, 12)} and ${head}`);
    return 0;
  }
  console.log(
    `native build: ${[...(depsChanged ? ["package.json dependencies"] : []), ...native].join(", ")} changed; running Gradle release build in an isolated checkout of ${head}`,
  );

  const root = git("rev-parse", "--show-toplevel").stdout.trim();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "native-build-"));
  const checkout = path.join(scratch, "checkout");
  try {
    const add = git("-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", checkout, head);
    if (add.status !== 0) {
      console.error(add.stderr);
      return 1;
    }
    const installedTreeDiffers = ["package.json", "bun.lock"].some((file) => {
      const installed = path.join(root, file);
      return show(head, file) !== (fs.existsSync(installed) ? fs.readFileSync(installed, "utf8") : "");
    });
    if (installedTreeDiffers) {
      const install = spawnSync("bun", ["install", "--frozen-lockfile", "--ignore-scripts"], {
        stdio: "inherit",
        cwd: checkout,
        env: gitEnv(),
      });
      if (install.status !== 0) return 1;
    } else {
      const modules = path.join(root, "node_modules");
      if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(checkout, "node_modules"));
    }
    for (const [cmd, args, cwd] of buildSteps) {
      if (spawnSync(cmd, args, { stdio: "inherit", cwd: path.join(checkout, cwd ?? ""), env: gitEnv() }).status !== 0) return 1;
    }
    return 0;
  } finally {
    git("worktree", "remove", "--force", checkout);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
};

const main = (): number => {
  if (process.argv.includes("--stdin")) {
    const revisions = pushedRevisions(fs.readFileSync(0, "utf8"));
    let status = 0;
    for (const revision of revisions) if (buildRevision(revision, option("--base")) !== 0) status = 1;
    return status;
  }
  return buildRevision(option("--head") ?? "HEAD", option("--base"));
};

if (import.meta.main) process.exit(main());
