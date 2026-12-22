import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checkEnv } from "../../scripts/check";
import { cleanFiles, type CleanFiles } from "../../scripts/clean-files";
import { checkTestInternals, isTestFile, type TestInternalsAllowlist } from "./test-internals";

export type Allowlist = { sizeAllowlist: { path: string; reason: string }[] } & TestInternalsAllowlist;
export type Limits = { maxFileBytes: number; maxAssetsBytes: number };
export type FileInfo = { path: string; bytes: number; text?: () => string };

const defaultLimits: Limits = { maxFileBytes: 1_000_000, maxAssetsBytes: 30_000_000 };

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

const catFile = (root: string, mode: "--batch" | "--batch-check", oids: string[]): Buffer => {
  if (oids.length === 0) return Buffer.alloc(0);
  const r = spawnSync("git", ["-C", root, "cat-file", mode], { input: oids.join("\n") + "\n", maxBuffer: 1 << 30, env: checkEnv() });
  if (r.status !== 0) throw new Error(`git cat-file ${mode} failed: ${r.stderr}`);
  return r.stdout;
};

/** Blob sizes for every oid, from one `git cat-file --batch-check` (one process per file took ~40 s on 2k files). */
const blobSizes = (root: string, oids: string[]): Map<string, number> => {
  const sizes = new Map<string, number>();
  for (const line of catFile(root, "--batch-check", [...new Set(oids)])
    .toString("utf8")
    .split("\n")) {
    const [oid, , size] = line.split(" ");
    if (oid && size) sizes.set(oid, Number(size));
  }
  return sizes;
};

/** Blob contents for the given oids, from one `git cat-file --batch`. */
const blobTexts = (root: string, oids: string[]): Map<string, string> => {
  const texts = new Map<string, string>();
  const out = catFile(root, "--batch", [...new Set(oids)]);
  let at = 0;
  while (at < out.length) {
    const eol = out.indexOf(10, at);
    const [oid, , size] = out.subarray(at, eol).toString("utf8").split(" ");
    const bytes = Number(size);
    texts.set(oid, out.subarray(eol + 1, eol + 1 + bytes).toString("utf8"));
    at = eol + 1 + bytes + 1;
  }
  return texts;
};

const MAX_TEXT = 5_000_000;

type Snapshot = { staged: FileInfo[]; working: FileInfo[]; allowlist: Allowlist; workingAllowlist: Allowlist };

/** What Git would commit (index blobs and the index allowlist), plus working copies that differ from the index or are untracked. */
const snapshot = (root: string, stagedOnly = false): Snapshot => {
  const entries = gitZ(root, ["ls-files", "-z", "--stage"]).map((e) => {
    const tab = e.indexOf("\t");
    const [mode, oid] = e.slice(0, tab).split(" ");
    return { mode, oid, path: e.slice(tab + 1) };
  });
  const blobs = entries.filter((e) => e.mode !== "160000");
  const sizes = blobSizes(
    root,
    blobs.map((e) => e.oid),
  );
  const needsText = (e: { oid: string; path: string }) =>
    (/\.json$/i.test(e.path) || e.path === "factory/repo-guards.json" || isTestFile(e.path)) && (sizes.get(e.oid) ?? 0) <= MAX_TEXT;
  const texts = blobTexts(
    root,
    blobs.filter(needsText).map((e) => e.oid),
  );
  const staged: FileInfo[] = blobs.map((e) => ({ path: e.path, bytes: sizes.get(e.oid) ?? 0, text: () => texts.get(e.oid) ?? "" }));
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
  const allowlist = parse(allow ? (texts.get(allow.oid) ?? null) : null);
  const workingAllowlist = !stagedOnly && fs.existsSync(workingAllow) ? parse(fs.readFileSync(workingAllow, "utf8")) : allowlist;
  return { staged, working, allowlist, workingAllowlist };
};

/** `stagedOnly` audits just what a commit would contain (pre-commit); otherwise working copies are audited too. */
export const runGuards = (root: string, stagedOnly = false, clean?: CleanFiles): string[] => {
  const { staged, working, allowlist, workingAllowlist } = snapshot(root, stagedOnly);
  const audits: [FileInfo[], Allowlist][] = stagedOnly
    ? [[staged, allowlist]]
    : [
        [staged, allowlist],
        [working, workingAllowlist],
      ];
  const problems = audits.flatMap(([files, list]) => [
    ...checkSizes(files, list),
    ...checkPersonalData(files),
    ...checkTestInternals(
      files.filter((f): f is FileInfo & { text: () => string } => f.text !== undefined),
      list,
      clean,
    ),
  ]);
  return [...new Set(problems)];
};

if (import.meta.main) {
  const rules = fs.readFileSync(path.join(import.meta.dir, "test-internals.ts"), "utf8");
  const clean = cleanFiles("test-internals", [rules]);
  const problems = runGuards(process.cwd(), process.argv.includes("--staged"), clean);
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }
  console.log("repo guards ok");
}
