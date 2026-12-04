const { execFileSync } = require("node:child_process");

const run = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const tryRun = (...args) => {
  try {
    return run(...args);
  } catch {
    return "";
  }
};

if (!tryRun("rev-parse", "--git-dir")) process.exit(0);
if (tryRun("config", "--get", "core.hooksPath")) process.exit(0);

// Per-worktree config keeps sibling worktrees' hooks untouched.
tryRun("config", "extensions.worktreeConfig", "true");
tryRun("config", "--worktree", "core.hooksPath", ".githooks");
