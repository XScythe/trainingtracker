// Runs sync.ts and deploy.ts as processes against a scratch origin and root checkout, with a scratch reconcile lock.
import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { factoryDir, LOCK_TIMEOUT_EXIT } from "./lib";

const SYNC = join(factoryDir, "scripts", "sync.ts");
const DEPLOY = join(factoryDir, "scripts", "deploy.ts");
const WORKFLOW = "factory/workflows/trainingtracker-factory.ts";
const scratch = mkdtempSync(join(tmpdir(), "tt-sync-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "pipe" })
    .toString()
    .trim();

let n = 0;
/** A bare origin, a pusher clone and a root clone on main, plus a HOME and a lock file of their own. */
function setup() {
  const dir = join(scratch, String(++n));
  const [origin, pusher, root, home] = ["origin.git", "pusher", "root", "home"].map((name) => join(dir, name));
  mkdirSync(join(home, ".t3", "workflows"), { recursive: true });
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, pusher);
  mkdirSync(join(pusher, "factory", "workflows"), { recursive: true });
  writeFileSync(join(pusher, WORKFLOW), "// v1\n");
  writeFileSync(join(pusher, "a.md"), "a\n");
  git(pusher, "add", ".");
  git(pusher, "commit", "-qm", "one");
  git(pusher, "push", "-q", "origin", "HEAD:main");
  git(dir, "clone", "-q", origin, root);
  const commit = (path: string, text: string) => {
    writeFileSync(join(pusher, path), text);
    git(pusher, "commit", "-qam", text);
    git(pusher, "push", "-q", "origin", "HEAD:main");
    return git(pusher, "rev-parse", "HEAD");
  };
  const env = {
    ...process.env,
    HOME: home,
    TT_RECONCILE_LOCK_FILE: join(dir, "reconcile.lock"),
    TT_SYNC_RETRY_MS: "200",
    TT_DEPLOY_CMD: `echo deployed >> '${join(dir, "deploys.log")}'`,
  };
  delete (env as Record<string, string | undefined>).TT_RECONCILE_LOCK_HELD;
  return { dir, root, home, env, commit, lock: env.TT_RECONCILE_LOCK_FILE };
}

const sync = (env: Record<string, string | undefined>, root: string) =>
  Bun.spawn([process.execPath, SYNC, "--root", root], { env, stdout: "pipe", stderr: "pipe" });
const finish = async (proc: ReturnType<typeof sync>) => ({
  code: await proc.exited,
  out: (await new Response(proc.stdout).text()).trim(),
  err: (await new Response(proc.stderr).text()).trim(),
});
/** Holds the reconcile lock for `seconds`, as another sync or deploy would. Resolves once it is held. */
async function holdLock(lock: string, seconds: number) {
  const marker = `${lock}.held`;
  const holder = Bun.spawn(["flock", lock, "sh", "-c", `touch '${marker}'; sleep ${seconds}`]);
  while (!existsSync(marker)) await Bun.sleep(20);
  return holder;
}

describe("sync.ts", () => {
  test("overlapping syncs all succeed and leave the root at origin's head", async () => {
    const s = setup();
    const head = s.commit("a.md", "b\n");
    const results = await Promise.all(Array.from({ length: 4 }, () => finish(sync(s.env, s.root))));
    for (const r of results) expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(results.map((r) => r.out)).toEqual(Array(4).fill("pulled; workflows unchanged"));
    expect(git(s.root, "rev-parse", "HEAD")).toBe(head);
  }, 30_000);

  test("waits for a lock another sync or deploy holds instead of racing it", async () => {
    const s = setup();
    s.commit("a.md", "c\n");
    const holder = await holdLock(s.lock, 2);
    const started = Date.now();
    const r = await finish(sync(s.env, s.root));
    expect(r.code).toBe(0);
    expect(Date.now() - started).toBeGreaterThanOrEqual(1500);
    await holder.exited;
  }, 30_000);

  test("a lock it cannot get in time fails visibly with the retry exit code", async () => {
    const s = setup();
    const holder = await holdLock(s.lock, 5);
    const r = await finish(sync({ ...s.env, TT_RECONCILE_LOCK_WAIT: "1" }, s.root));
    expect(r.code).toBe(LOCK_TIMEOUT_EXIT);
    expect(r.err).toContain("run it again");
    holder.kill();
  }, 30_000);

  test("a pull Git refuses (its index lock held) fails the step after retrying, instead of reporting success", async () => {
    const s = setup();
    s.commit("a.md", "d\n");
    writeFileSync(join(s.root, ".git", "index.lock"), "");
    const r = await finish(sync(s.env, s.root));
    expect(r.code).toBe(1);
    expect(r.err).toContain("sync failed: git pull --ff-only, 3 attempts");
    // Once the cause is gone, running it again (what `t3 workflow resume` does) succeeds.
    rmSync(join(s.root, ".git", "index.lock"));
    expect((await finish(sync(s.env, s.root))).code).toBe(0);
  }, 30_000);

  test("a pull that cannot fast-forward fails the step", async () => {
    const s = setup();
    s.commit("a.md", "e\n");
    writeFileSync(join(s.root, "local.md"), "x\n");
    git(s.root, "add", ".");
    git(s.root, "commit", "-qm", "local");
    const r = await finish(sync(s.env, s.root));
    expect(r.code).toBe(1);
    expect(r.err).toContain("sync failed");
  }, 30_000);

  for (const [name, make] of [
    ["missing", (dir: string) => join(dir, "missing")],
    [
      "a plain file",
      (dir: string) => {
        writeFileSync(join(dir, "file"), "x\n");
        return join(dir, "file");
      },
    ],
    [
      "not a repository",
      (dir: string) => {
        mkdirSync(join(dir, "empty"));
        return join(dir, "empty");
      },
    ],
  ] as const)
    test(`a root checkout that is ${name} fails the step visibly, without a stack trace`, async () => {
      const s = setup();
      const r = await finish(sync(s.env, make(s.dir)));
      expect(r.code).toBe(1);
      expect(r.err).toStartWith("sync failed: cannot read the root checkout");
      expect(r.err).not.toContain("    at ");
    }, 30_000);

  test("a busy root checkout is skipped, not pulled", async () => {
    const s = setup();
    s.commit("a.md", "f\n");
    writeFileSync(join(s.root, "a.md"), "dirty\n");
    expect((await finish(sync(s.env, s.root))).out).toBe("skipped: root checkout busy (main, uncommitted changes)");
  }, 30_000);

  test("a changed workflow file schedules one deploy, detached and without the lock", async () => {
    const s = setup();
    s.commit(WORKFLOW, "// v2\n");
    const r = await finish(sync(s.env, s.root));
    expect(r.out).toBe("pulled; deploy scheduled");
    const log = join(s.dir, "deploys.log");
    // The shell creates the file before it writes the line, so wait for the line, not the file.
    const deploys = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
    for (let i = 0; i < 100 && deploys() === ""; i++) await Bun.sleep(50);
    expect(deploys()).toBe("deployed\n");
  }, 30_000);
});

describe("deploy.ts shares the lock", () => {
  test("a manual deploy waits for a sync's lock and leaves the link alone until it has it", async () => {
    const s = setup();
    const link = join(s.home, ".t3", "workflows", "trainingtracker-factory.ts");
    symlinkSync("/somewhere/else.ts", link);
    const holder = await holdLock(s.lock, 5);
    const proc = Bun.spawn([process.execPath, DEPLOY, "--no-dispatch"], {
      env: { ...s.env, TT_RECONCILE_LOCK_WAIT: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const r = await finish(proc);
    expect(r.code).toBe(LOCK_TIMEOUT_EXIT);
    expect(readlinkSync(link)).toBe("/somewhere/else.ts");
    holder.kill();
  }, 30_000);
});
