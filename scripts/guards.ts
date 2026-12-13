import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const toolBinDir = (cwd: string): string => {
  const r = spawnSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  return r.status === 0 ? path.join(r.stdout.trim(), "tools/bin") : path.join(cwd, ".tools/bin");
};

const binDir = toolBinDir(process.cwd());
const tool = (name: string) => (fs.existsSync(path.join(binDir, name)) ? path.join(binDir, name) : name);

const hasOriginMain = () => spawnSync("git", ["rev-parse", "--verify", "-q", "origin/main"]).status === 0;

/** Commits on origin/main were scanned when they landed; locally only the commits being pushed need it. CI scans all history. */
export const gitleaksScope = (quick: boolean, env: Record<string, string | undefined> = process.env, onMain = hasOriginMain): string[] => {
  if (quick) return ["--staged"];
  return !env.CI && onMain() ? ["--log-opts=origin/main..HEAD"] : [];
};

const guardCommands = (quick = false): { name: string; command: string[] }[] => [
  { name: "repo-guards", command: ["bun", "factory/scripts/repo-guards.ts", ...(quick ? ["--staged"] : [])] },
  { name: "raw-palette", command: ["bun", "scripts/raw-palette.ts"] },
  { name: "ui-primitives", command: ["bun", "scripts/ui-primitives.ts"] },
  { name: "glossary-words", command: ["bun", "scripts/glossary-words.ts"] },
  { name: "gitleaks", command: [tool("gitleaks"), "git", "--no-banner", "--redact", ...gitleaksScope(quick)] },
  { name: "actionlint", command: [tool("actionlint")] },
  { name: "zizmor", command: [tool("zizmor"), "--offline", "--format", "plain", ".github/workflows"] },
];

if (import.meta.main) {
  if (!["gitleaks", "actionlint", "zizmor"].every((n) => fs.existsSync(path.join(binDir, n)))) {
    spawnSync("bash", [path.resolve(__dirname, "setup-tools.sh")], { stdio: "inherit" });
  }
  let code = 0;
  for (const g of guardCommands(process.argv.includes("--quick"))) {
    const [program = "", ...args] = g.command;
    const r = spawnSync(program, args, { encoding: "utf8" });
    if (r.error) {
      console.error(`✗ ${g.name}: ${r.error.message}. Run scripts/setup-tools.sh`);
      code = 1;
    } else if (r.status !== 0) {
      console.error(`✗ ${g.name} failed\n${r.stdout}${r.stderr}`);
      code = 1;
    }
  }
  process.exit(code);
}
