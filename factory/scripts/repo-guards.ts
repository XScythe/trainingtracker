import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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
      problems.push(`${f.path} is ${f.bytes} bytes, over ${limits.maxFileBytes}; shrink it or list it with a reason in factory/repo-guards.json`);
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
    if (PERSONAL_EXT.test(f.path) || (f.path.endsWith(".json") && f.text && looksLikeBackup(f.text()))) {
      if (!fixture) problems.push(`${f.path} looks like personal data (export or Backup) outside tests/fixtures/`);
      else if (!base.startsWith("synthetic-")) problems.push(`${f.path} is a fixture but is not marked synthetic (prefix the name with synthetic-)`);
    }
  }
  return problems;
};

const git = (...args: string[]) => {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
};

export const trackedFiles = (root: string): FileInfo[] =>
  git("-C", root, "ls-files", "--cached", "--others", "--exclude-standard")
    .filter((p) => fs.existsSync(path.join(root, p)) && fs.statSync(path.join(root, p)).isFile())
    .map((p) => ({
      path: p,
      bytes: fs.statSync(path.join(root, p)).size,
      text: () => (fs.statSync(path.join(root, p)).size > 5_000_000 ? "" : fs.readFileSync(path.join(root, p), "utf8")),
    }));

export const runGuards = (root: string): string[] => {
  const allowPath = path.join(root, "factory/repo-guards.json");
  const allowlist: Allowlist = fs.existsSync(allowPath) ? JSON.parse(fs.readFileSync(allowPath, "utf8")) : { sizeAllowlist: [] };
  const files = trackedFiles(root);
  return [...checkSizes(files, allowlist), ...checkPersonalData(files)];
};

if (import.meta.main) {
  const problems = runGuards(process.cwd());
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }
  console.log("repo guards ok");
}
