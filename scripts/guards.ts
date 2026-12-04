import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const binDir = path.resolve(process.cwd(), ".tools/bin");
const tool = (name: string) => (fs.existsSync(path.join(binDir, name)) ? path.join(binDir, name) : name);

export const guardCommands = (quick = false): { name: string; command: string[] }[] => [
  { name: "repo-guards", command: ["bun", "factory/scripts/repo-guards.ts"] },
  { name: "gitleaks", command: [tool("gitleaks"), "git", "--no-banner", "--redact", ...(quick ? ["--staged"] : [])] },
  { name: "actionlint", command: [tool("actionlint")] },
  { name: "zizmor", command: [tool("zizmor"), "--offline", "--format", "plain", ".github/workflows"] },
];

if (import.meta.main) {
  let code = 0;
  for (const g of guardCommands(process.argv.includes("--quick"))) {
    const r = spawnSync(g.command[0], g.command.slice(1), { encoding: "utf8" });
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
