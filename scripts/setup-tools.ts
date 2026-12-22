// Installs the pinned guard binaries (gitleaks, actionlint, zizmor) once per clone, into <git common dir>/tools/bin,
// so every linked worktree shares them and no ignored file lands in a worktree (the pruner keeps worktrees that have any).
// Outside a git checkout it falls back to ./.tools/bin.
// Works on the VPS and in CI (linux x86_64/arm64). Safe to re-run.
import { chmodSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");

/** Where the guard binaries live: shared by every worktree of the clone. */
export const toolBinDir = (cwd: string): string => {
  const common = Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], { stderr: "ignore" });
  return common.exitCode === 0 ? path.join(common.stdout.toString().trim(), "tools", "bin") : path.join(cwd, ".tools", "bin");
};

type Tool = { name: string; version: string; url: string };

const pinnedTools = (arch = process.arch): Tool[] => {
  const a = { x64: { gl: "x64", al: "amd64", zz: "x86_64" }, arm64: { gl: "arm64", al: "arm64", zz: "aarch64" } }[arch as "x64" | "arm64"];
  if (!a) throw new Error(`unsupported arch ${arch}`);
  const gitleaks = "8.30.0";
  const actionlint = "1.7.7";
  const zizmor = "1.33.1";
  return [
    {
      name: "gitleaks",
      version: gitleaks,
      url: `https://github.com/gitleaks/gitleaks/releases/download/v${gitleaks}/gitleaks_${gitleaks}_linux_${a.gl}.tar.gz`,
    },
    {
      name: "actionlint",
      version: actionlint,
      url: `https://github.com/rhysd/actionlint/releases/download/v${actionlint}/actionlint_${actionlint}_linux_${a.al}.tar.gz`,
    },
    {
      name: "zizmor",
      version: zizmor,
      url: `https://github.com/zizmorcore/zizmor/releases/download/v${zizmor}/zizmor-${a.zz}-unknown-linux-gnu.tar.gz`,
    },
  ];
};

const installed = (file: string, version: string): boolean => {
  try {
    const r = Bun.spawnSync([file, "--version"]);
    return r.exitCode === 0 && (r.stdout.toString() + r.stderr.toString()).includes(version);
  } catch {
    return false; // not there, or not executable
  }
};

/** Downloads `tool`'s release archive and writes its binary to `bin`, unless that version is there already. */
const install = async (tool: Tool, bin: string): Promise<void> => {
  const file = path.join(bin, tool.name);
  if (installed(file, tool.version)) return;
  const res = await fetch(tool.url);
  if (!res.ok) throw new Error(`${tool.name}: GET ${tool.url}: ${res.status}`);
  const entries = await new Bun.Archive(await res.bytes()).files();
  const entry = [...entries].find(([name]) => path.posix.basename(name) === tool.name)?.[1];
  if (!entry) throw new Error(`${tool.name}: no ${tool.name} binary in ${tool.url}`);
  // Written beside it and renamed over it, like `install`: a guard running the old binary keeps its copy.
  const tmp = `${file}.${process.pid}.tmp`;
  await Bun.write(tmp, entry);
  chmodSync(tmp, 0o755);
  renameSync(tmp, file);
};

/** Installs every pinned tool into `bin` that is not there at its version. */
export const installTools = async (bin: string, tools = pinnedTools()): Promise<void> => {
  mkdirSync(bin, { recursive: true });
  await Promise.all(tools.map((t) => install(t, bin)));
};

if (import.meta.main) {
  const bin = toolBinDir(root);
  await installTools(bin);
  console.log(`tools ok in ${bin}`);
}
