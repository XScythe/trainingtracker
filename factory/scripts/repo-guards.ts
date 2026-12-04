import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checkEnv } from "../../scripts/check";

export type Allowlist = { sizeAllowlist: { path: string; reason: string }[] };
export type Limits = { maxFileBytes: number; maxAssetsBytes: number };
export type FileInfo = { path: string; bytes: number; text?: () => string };

export const defaultLimits: Limits = { maxFileBytes: 1_000_000, maxAssetsBytes: 30_000_000 };

const PERSONAL_EXT = /\.(xlsx|xls|csv)$/i;

const isFixture = (p: string) => /(^|\/)(tests|src)\/(.*\/)?fixtures\//.test(p) || p.startsWith("tests/fixtures/");

export const checkSizes = (files: FileInfo[], allowlist: Allowlist, limits: Limits = defaultLimits): string[] => {
  const problems: string[] = [];
  const allowed = new Map(allowlist.sizeAllowlist.map((e) => [e.path, e.reason]));
  for (const [p, reason] of allowed) if (!reason.trim()) problems.push(`size allowlist entry ${p} needs a reason`);
  for (const f of files) {
    if (f.bytes > limits.maxFileBytes && !allowed.get(f.path)?.trim()) {
      problems.push(
        `${f.path} is ${f.bytes} bytes, over ${limits.maxFileBytes}; shrink it or list it with a reason in factory/repo-guards.json`,
      );
    }
  }
  const assets = files.filter((f) => f.path.startsWith("assets/")).reduce((n, f) => n + f.bytes, 0);
  if (assets > limits.maxAssetsBytes) problems.push(`assets/ is ${assets} bytes, over its ${limits.maxAssetsBytes} byte budget`);
  return problems;
};

const looksLikeBackup = (text: string): boolean => {
  try {
    const data = JSON.parse(text);
    return typeof data === "object" && data !== null && !Array.isArray(data) && ("backupVersion" in data || "setLogs" in data);
  } catch {
    return false;
  }
};

export const checkPersonalData = (files: FileInfo[]): string[] => {
  const problems: string[] = [];
  for (const f of files) {
    const base = path.posix.basename(f.path);
    const fixture = isFixture(f.path);
    if (PERSONAL_EXT.test(f.path) || (/\.json$/i.test(f.path) && f.text && looksLikeBackup(f.text()))) {
      if (!fixture) problems.push(`${f.path} looks like personal data (export or Backup) outside tests/fixtures/`);
      else if (!base.startsWith("synthetic-"))
        problems.push(`${f.path} is a fixture but is not marked synthetic (prefix the name with synthetic-)`);
    }
  }
  return problems;
};

const gitZ = (root: string, args: string[]): string[] => {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 28, env: checkEnv() });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.split("\0").filter(Boolean);
};

const blob = (root: string, oid: string) =>
  spawnSync("git", ["-C", root, "cat-file", "blob", oid], { maxBuffer: 1 << 28, env: checkEnv() }).stdout;

const MAX_TEXT = 5_000_000;

export type Snapshot = { staged: FileInfo[]; working: FileInfo[]; allowlist: Allowlist; workingAllowlist: Allowlist };

/** What Git would commit (index blobs and the index allowlist), plus working copies that differ from the index or are untracked. */
export const snapshot = (root: string, stagedOnly = false): Snapshot => {
  const entries = gitZ(root, ["ls-files", "-z", "--stage"]).map((e) => {
    const tab = e.indexOf("\t");
    const [mode, oid] = e.slice(0, tab).split(" ");
    return { mode: mode!, oid: oid!, path: e.slice(tab + 1) };
  });
  const staged: FileInfo[] = entries
    .filter((e) => e.mode !== "160000")
    .map((e) => {
      const data = blob(root, e.oid);
      return { path: e.path, bytes: data.length, text: () => (data.length > MAX_TEXT ? "" : data.toString("utf8")) };
    });
  const diverged = stagedOnly
    ? []
    : [...new Set([...gitZ(root, ["diff", "-z", "--name-only"]), ...gitZ(root, ["ls-files", "-z", "--others", "--exclude-standard"])])];
  const working: FileInfo[] = diverged
    .filter((p) => fs.existsSync(path.join(root, p)) && fs.statSync(path.join(root, p)).isFile())
    .map((p) => {
      const full = path.join(root, p);
      return {
        path: p,
        bytes: fs.statSync(full).size,
        text: () => (fs.statSync(full).size > MAX_TEXT ? "" : fs.readFileSync(full, "utf8")),
      };
    });
  const allow = entries.find((e) => e.path === "factory/repo-guards.json");
  const workingAllow = path.join(root, "factory/repo-guards.json");
  const parse = (raw: string | null): Allowlist => (raw ? JSON.parse(raw) : { sizeAllowlist: [] });
  const allowlist = parse(allow ? blob(root, allow.oid).toString("utf8") : null);
  const workingAllowlist = !stagedOnly && fs.existsSync(workingAllow) ? parse(fs.readFileSync(workingAllow, "utf8")) : allowlist;
  return { staged, working, allowlist, workingAllowlist };
};

/** `stagedOnly` audits just what a commit would contain (pre-commit); otherwise working copies are audited too. */
export const runGuards = (root: string, stagedOnly = false): string[] => {
  const { staged, working, allowlist, workingAllowlist } = snapshot(root, stagedOnly);
  const audits: [FileInfo[], Allowlist][] = stagedOnly
    ? [[staged, allowlist]]
    : [
        [staged, allowlist],
        [working, workingAllowlist],
      ];
  const problems = audits.flatMap(([files, list]) => [...checkSizes(files, list), ...checkPersonalData(files)]);
  return [...new Set(problems)];
};

if (import.meta.main) {
  const problems = runGuards(process.cwd(), process.argv.includes("--staged"));
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }
  console.log("repo guards ok");
}
