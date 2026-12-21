import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const run = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const tryRun = (...args: string[]) => {
  try {
    return run(...args);
  } catch {
    return "";
  }
};

const isGeneratedByLefthook = (content: string, name: string) =>
  content.includes("call_lefthook()") && content.includes(`call_lefthook run "${name}"`);

if (!tryRun("rev-parse", "--git-dir")) process.exit(0);

// An earlier factory setup pointed this clone's own core.hooksPath at .githooks or an empty directory, which skips the hooks.
const localHooksPath = tryRun("config", "--local", "--get", "core.hooksPath");
if (localHooksPath) {
  const top = run("rev-parse", "--show-toplevel");
  const dir = path.resolve(top, localHooksPath);
  const empty = !fs.existsSync(dir) || (fs.statSync(dir).isDirectory() && fs.readdirSync(dir).length === 0);
  if (empty) tryRun("config", "--local", "--unset-all", "core.hooksPath");
}

const hooksPath = tryRun("config", "--get", "core.hooksPath");

try {
  const hooksDir = path.resolve(run("rev-parse", "--git-path", "hooks"));
  const toplevel = fs.realpathSync(run("rev-parse", "--show-toplevel"));
  const relative = path.relative(toplevel, fs.existsSync(hooksDir) ? fs.realpathSync(hooksDir) : hooksDir);
  if (hooksPath && (relative.startsWith("..") || path.isAbsolute(relative))) {
    console.warn(
      `install-hooks: core.hooksPath is set (${hooksPath}) outside this checkout; not installing. Run "bun run check" before pushing.`,
    );
    process.exit(0);
  }
  for (const name of ["pre-commit", "pre-push"]) {
    const hook = path.join(hooksDir, name);
    if (fs.existsSync(hook) && !isGeneratedByLefthook(fs.readFileSync(hook, "utf8"), name)) {
      console.warn(
        `install-hooks: ${hook} already exists and is not managed by lefthook; leaving it alone. Run "bun run check" before pushing.`,
      );
      process.exit(0);
    }
  }
  const lefthook = path.resolve(import.meta.dir, "../node_modules/.bin/lefthook");
  execFileSync(lefthook, hooksPath ? ["install", "--force"] : ["install"], { stdio: "inherit" });
  const active = path.join(hooksDir, "pre-push");
  if (!fs.existsSync(active)) throw new Error(`no pre-push hook at ${active} after install`);
} catch (error) {
  console.warn(`install-hooks: could not install lefthook hooks: ${error instanceof Error ? error.message : String(error)}`);
}
