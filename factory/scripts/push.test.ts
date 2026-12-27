import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/push.ts");
// Under the pre-push hook, Git's own variables would aim these scratch repositories at the real one.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
let dir: string;
const run = (command: string, args: string[], cwd = join(dir, "clone")) => spawnSync(command, args, { cwd, env, encoding: "utf8" });
const git = (...args: string[]) => run("git", args).stdout.trim();
const push = (...args: string[]) => {
  const r = run("bun", [SCRIPT, ...args]);
  return { status: r.status, output: r.stdout + r.stderr };
};
const hook = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
};
const remoteHead = (branch: string) => git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tt-push-test-"));
  run("git", ["init", "-q", "--bare", "origin.git"], dir);
  run("git", ["clone", "-q", "origin.git", "clone"], dir);
  git("checkout", "-q", "-b", "work");
  git("config", "core.hooksPath", ".git/hooks");
  git("-c", "user.name=t", "-c", "user.email=t@e.invalid", "commit", "-q", "--allow-empty", "-m", "one");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("pushes the checked-out branch and says where the remote is", () => {
  const { status, output } = push();
  expect(status).toBe(0);
  expect(output).toContain(`push: done, origin's work is at ${git("rev-parse", "HEAD")}`);
  expect(remoteHead("work")).toBe(git("rev-parse", "HEAD"));
});

test("a refused push fails, says so last, and shows the end of the check's output", () => {
  hook(join(dir, "clone/.git/hooks/pre-push"), "seq 1 500; echo 'jest failed'; exit 1");
  const { status, output } = push();
  expect(status).not.toBe(0);
  expect(output).toContain("jest failed");
  expect(output.split("\n").length).toBeLessThan(60);
  expect(output.trim().split("\n").at(-1)).toContain("push: FAILED, work is not updated");
  expect(remoteHead("work")).toBe("");
});

test("says where to follow the check before it runs", () => {
  hook(join(dir, "clone/.git/hooks/pre-push"), "echo 'jest failed'; exit 1");
  const { output } = push();
  expect(output).toMatch(/^push: checking, then pushing work\. Follow it: \S+push\.log\n/);
  expect(output.indexOf("Follow it")).toBeLessThan(output.indexOf("jest failed"));
});

test("a remote that ends up somewhere else fails", () => {
  // Accepts the push, then takes the branch away.
  hook(join(dir, "origin.git/hooks/post-receive"), "git update-ref -d refs/heads/work");
  const { status, output } = push();
  expect(status).toBe(1);
  expect(output).toContain("origin's work is at nothing");
});

test("a detached checkout needs the branch named", () => {
  git("checkout", "-q", "--detach");
  expect(push().status).toBe(1);
  expect(remoteHead("work")).toBe("");
  expect(push("work").status).toBe(0);
  expect(remoteHead("work")).toBe(git("rev-parse", "HEAD"));
});
