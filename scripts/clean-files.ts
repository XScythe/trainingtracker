// Remembers which files a guard found nothing in, so that a run parses only what changed since: with the TypeScript
// parser, reading every test file took 14 CPU seconds on each commit and each check. A file is remembered by its path and
// content, under the content of everything else that decides the guard's answer. Never in CI, which reads every file.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";

export type CleanFiles = { has: (file: string, text: string) => boolean; add: (file: string, text: string) => void };

const digest = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

/** `deciding`: the content of the files that hold the guard's rules. Undefined where nothing is remembered. */
export const cleanFiles = (
  guard: string,
  deciding: string[],
  env: Record<string, string | undefined> = process.env,
): CleanFiles | undefined => {
  if (env.CI || env.TT_CHECK_NO_CACHE) return undefined;
  const dir = env.TT_CHECK_CACHE_DIR ?? path.join(os.tmpdir(), "trainingtracker-check-cache");
  const list = path.join(dir, `clean-${guard}-${digest(ts.version, ...deciding).slice(0, 32)}`);
  const known = new Set(fs.existsSync(list) ? fs.readFileSync(list, "utf8").split("\n") : []);
  return {
    has: (file, text) => known.has(digest(file, text)),
    // One short append per file, so guards of several worktrees can write the same list.
    add: (file, text) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(list, `${digest(file, text)}\n`);
    },
  };
};
