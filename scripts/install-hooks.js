const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const MARKER = "# trainingtracker: pre-push check";
const BLOCK = `${MARKER}\nbun run check || exit 1\n`;

const run = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

try {
  run("rev-parse", "--git-dir");
} catch {
  process.exit(0);
}

try {
  const hooksDir = path.resolve(run("rev-parse", "--git-path", "hooks"));
  const hook = path.join(hooksDir, "pre-push");
  fs.mkdirSync(hooksDir, { recursive: true });
  if (!fs.existsSync(hook)) {
    fs.writeFileSync(hook, `#!/bin/sh\n${BLOCK}`, { mode: 0o755 });
  } else {
    const existing = fs.readFileSync(hook, "utf8");
    if (existing.includes(MARKER)) process.exit(0);
    if (!/^#!\s*\/(usr\/)?bin\/(env\s+)?(ba|da)?sh/.test(existing)) {
      throw new Error(`existing ${hook} is not a shell script; add "bun run check" to it manually`);
    }
    if (/^\s*exec\s/m.test(existing)) {
      throw new Error(`existing ${hook} uses exec; add "bun run check" to it manually`);
    }
    fs.writeFileSync(hook, `${existing.replace(/\n*$/, "\n")}${BLOCK}`);
  }
  fs.chmodSync(hook, 0o755);
} catch (error) {
  console.error(`install-hooks: could not install pre-push check: ${error.message}`);
  process.exit(1);
}
