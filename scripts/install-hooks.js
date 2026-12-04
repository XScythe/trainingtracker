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

const hooksPath = tryRun("config", "--get", "core.hooksPath");
if (hooksPath) {
  console.warn(`install-hooks: core.hooksPath is set (${hooksPath}); not installing. Run "bun run check" before pushing.`);
  process.exit(0);
}

try {
  const hooksDir = path.resolve(run("rev-parse", "--git-path", "hooks"));
  const hook = path.join(hooksDir, "pre-push");
  if (fs.existsSync(hook)) {
    console.warn(`install-hooks: ${hook} already exists; leaving it alone. Run "bun run check" before pushing.`);
    process.exit(0);
  }
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\nbun run check || exit 1\n", { mode: 0o755 });
} catch (error) {
  console.warn(`install-hooks: could not install pre-push check: ${error.message}`);
}
