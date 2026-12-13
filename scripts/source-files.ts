import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * The script files under `dirs` that a guard reads, sorted: in a Git checkout, the tracked files and the untracked ones Git
 * does not ignore (so a test's ignored scratch fixture, created and deleted while the guard runs, is never read); outside
 * one, every file found. Files deleted since the listing are left out.
 */
export const sourceFiles = (root: string, dirs: string[]): string[] => {
  const present = dirs.filter((dir) => fs.existsSync(path.join(root, dir)));
  if (present.length === 0) return [];
  const git = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...present], {
    cwd: root,
    encoding: "utf8",
  });
  const listed =
    git.status === 0
      ? git.stdout.split("\0").filter(Boolean)
      : present.flatMap((dir) =>
          fs
            .readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
            .map((f) => path.posix.join(dir, f.replaceAll("\\", "/"))),
        );
  return [...new Set(listed)]
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && fs.statSync(path.join(root, f), { throwIfNoEntry: false })?.isFile())
    .sort();
};
