// Pushes the checked-out commit and says for certain whether it arrived. The pre-push hook runs the full check, whose
// output is long: cut to its tail with a pipe, `git push` reports the pipe's exit code and a refused push looks like a
// success. This prints the tail itself, asks the remote for the branch's head, and exits non-zero unless it is this commit.
// Usage: bun run push [<branch>] [git push options]   (the branch defaults to the checked-out one)
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TAIL = 40;
const git = (...args: string[]) => {
  const r = spawnSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return { ok: r.status === 0, out: r.stdout.trim() };
};
const fail = (message: string, code = 1): never => {
  console.error(message);
  process.exit(code);
};

const args = process.argv.slice(2);
const options = args.filter((arg) => arg.startsWith("-"));
const branch = args.find((arg) => !arg.startsWith("-")) ?? git("symbolic-ref", "--quiet", "--short", "HEAD").out;
if (!branch) fail("push: no branch is checked out. Name the one to push to: bun run push <branch>");

const head = git("rev-parse", "HEAD").out;
const log = join(mkdtempSync(join(tmpdir(), "tt-push-")), "push.log");
const file = openSync(log, "w");
// First, so that a check under way can be followed: a push may wait for its turn and run for many minutes.
console.log(`push: checking, then pushing ${branch}. Follow it: ${log}`);
const pushed = spawnSync("git", ["push", ...options, "origin", `HEAD:refs/heads/${branch}`], { stdio: ["ignore", file, file] });
closeSync(file);
console.log(readFileSync(log, "utf8").trimEnd().split("\n").slice(-TAIL).join("\n"));
if (pushed.status !== 0) fail(`push: FAILED, ${branch} is not updated (git exit ${pushed.status ?? pushed.signal})`, pushed.status ?? 1);

const remote = git("ls-remote", "origin", `refs/heads/${branch}`);
const there = remote.out.split("\t")[0];
if (!remote.ok || there !== head) fail(`push: FAILED, origin's ${branch} is at ${there || "nothing"}, not ${head}`);
console.log(`push: done, origin's ${branch} is at ${head}`);
