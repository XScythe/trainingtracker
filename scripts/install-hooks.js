const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const run = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const tryRun = (...args) => {
  try {
    return run(...args);
  } catch {
    return "";
  }
};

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
if (hooksPath) {
  console.warn(`install-hooks: core.hooksPath is set (${hooksPath}); not installing. Run "bun run check" before pushing.`);
  process.exit(0);
}

try {
  const hooksDir = path.resolve(run("rev-parse", "--git-path", "hooks"));
  for (const name of ["pre-commit", "pre-push"]) {
    const hook = path.join(hooksDir, name);
    if (fs.existsSync(hook)) {
      console.warn(`install-hooks: ${hook} already exists; leaving it alone. Run "bun run check" before pushing.`);
      process.exit(0);
    }
  }
  const lefthook = path.resolve(__dirname, "../node_modules/.bin/lefthook");
  execFileSync(lefthook, ["install"], { stdio: "inherit" });
} catch (error) {
  console.warn(`install-hooks: could not install lefthook hooks: ${error.message}`);
}
