// The implementer's work-in-progress branch, against real Git: a bare origin, a main clone and linked worktrees, the
// places an agent really finds itself (a fresh detached worktree, another local branch name, the branch held by an
// older worktree). `gh` is faked on PATH: it only answers which branches have a merged PR.
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { factoryDir } from "./lib";
import { type Call, runWorkflow } from "./workflow-harness";

// Each case starts several processes; a loaded host (other agents' checks) makes that slow.
setDefaultTimeout(60_000);
const SCRIPT = join(import.meta.dir, "wip-branch.ts");
let dir: string;
let merged: string[];
let ghFails: boolean;

const git = (cwd: string, ...args: string[]): string => {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: gitEnv() });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} in ${cwd}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
};
const gitEnv = () => ({
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
});
const wip = (cwd: string, ...args: string[]) => run(cwd, SCRIPT, args);
const run = (cwd: string, script: string, args: string[]) => {
  const result = Bun.spawnSync([process.execPath, script, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...gitEnv(),
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      FAKE_GH_MERGED: merged.join(","),
      FAKE_GH_FAILS: ghFails ? "1" : "",
    },
  });
  const out = result.stdout.toString().trim();
  return { exit: result.exitCode, json: out === "" ? null : (JSON.parse(out) as Record<string, unknown>) };
};
const commit = (cwd: string, file: string, text = file) => {
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", `add ${file}`);
  return git(cwd, "rev-parse", "HEAD");
};
const originTip = (branch: string) => git(join(dir, "main"), "ls-remote", "--heads", "origin", `refs/heads/${branch}`).split("\t")[0] ?? "";
const originBranches = () =>
  git(join(dir, "main"), "ls-remote", "--heads", "origin")
    .split("\n")
    .map((line) => line.split("\t")[1].replace("refs/heads/", ""))
    .sort();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wip-branch-"));
  merged = [];
  ghFails = false;
  Bun.spawnSync(["mkdir", join(dir, "bin")]);
  writeFileSync(
    join(dir, "bin", "gh"),
    `#!/bin/sh
[ -n "$FAKE_GH_FAILS" ] && { echo "gh: network down" >&2; exit 1; }
# gh pr list --head <branch> --state merged --json url --jq length
branch="$4"
case ",$FAKE_GH_MERGED," in *",$branch,"*) echo 1;; *) echo 0;; esac
`,
    { mode: 0o755 },
  );
  git(dir, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(dir, "clone", "-q", "origin.git", "main");
  commit(join(dir, "main"), "README.md");
  git(join(dir, "main"), "push", "-q", "origin", "HEAD:refs/heads/main");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A fresh agent worktree: detached at origin/main, as T3 makes it (`baseRef: origin/main`). */
const agentWorktree = (name = "agent") => {
  const path = join(dir, name);
  git(join(dir, "main"), "fetch", "-q", "origin");
  git(join(dir, "main"), "worktree", "add", "-q", "--detach", path, "origin/main");
  return path;
};
/** An earlier attempt's pushed work in progress; its branch stays checked out in the worktree `held`. */
const earlierAttempt = (branch: string, files = ["step-1.ts"]) => {
  const held = join(dir, "held");
  git(join(dir, "main"), "worktree", "add", "-q", "-b", branch, held, "origin/main");
  let tip = "";
  for (const file of files) tip = commit(held, file);
  git(held, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  return { held, tip };
};

describe("wip-branch resume", () => {
  test("a fresh ticket has no branch to continue", () => {
    const agent = agentWorktree();
    expect(wip(agent, "resume", "7")).toEqual({ exit: 0, json: { branch: null } });
    expect(git(agent, "rev-parse", "HEAD")).toBe(git(agent, "rev-parse", "origin/main"));
  });

  test("continues the earlier attempt's pushed branch although an older worktree still holds it", () => {
    const { tip } = earlierAttempt("factory/issue-7-foo");
    const agent = agentWorktree();
    // Checking the branch out here is what the old instructions said, and git refuses it.
    expect(() => git(agent, "checkout", "factory/issue-7-foo")).toThrow(/already (checked out|used by worktree)/);
    expect(wip(agent, "resume", "7")).toEqual({ exit: 0, json: { branch: "factory/issue-7-foo", sha: tip } });
    expect(git(agent, "rev-parse", "HEAD")).toBe(tip);
  });

  test("works from a detached HEAD and from a differently named local branch", () => {
    const { tip } = earlierAttempt("factory/issue-7-foo");
    const detached = agentWorktree("detached");
    expect(wip(detached, "resume", "7").json).toEqual({ branch: "factory/issue-7-foo", sha: tip });
    const named = join(dir, "named");
    git(join(dir, "main"), "worktree", "add", "-q", "-b", "t3/some-thread", named, "origin/main");
    expect(wip(named, "resume", "7").json).toEqual({ branch: "factory/issue-7-foo", sha: tip });
    expect(git(named, "rev-parse", "HEAD")).toBe(tip);
  });

  test("finds the branch as it is now, not as an earlier attempt first found it", () => {
    const first = earlierAttempt("factory/issue-7-foo");
    const agent = agentWorktree();
    expect(wip(agent, "resume", "7").json).toEqual({ branch: "factory/issue-7-foo", sha: first.tip });
    // That attempt pushes more, dies, and a retry of the same step starts in a new worktree.
    commit(agent, "step-2.ts");
    expect(wip(agent, "push", "factory/issue-7-foo").exit).toBe(0);
    const retry = agentWorktree("retry");
    expect(wip(retry, "resume", "7").json).toEqual({ branch: "factory/issue-7-foo", sha: originTip("factory/issue-7-foo") });
    expect(originTip("factory/issue-7-foo")).not.toBe(first.tip);
    expect(git(retry, "ls-files", "step-2.ts")).toBe("step-2.ts");
  });

  test("a branch whose PR merged is finished work, and another ticket's branch is not this ticket's", () => {
    earlierAttempt("factory/issue-7-foo");
    git(
      join(dir, "main"),
      "push",
      "-q",
      "origin",
      "origin/main:refs/heads/factory/issue-70-other",
      "origin/main:refs/heads/factory/issue-17-x",
    );
    merged = ["factory/issue-7-foo"];
    const agent = agentWorktree();
    expect(wip(agent, "resume", "7").json).toEqual({ branch: null });
    expect(wip(agent, "resume", "70").json).toMatchObject({ branch: "factory/issue-70-other" });
  });

  test("with several unmerged branches it continues the newest, and skips a merged newer one", () => {
    git(join(dir, "main"), "push", "-q", "origin", "origin/main:refs/heads/factory/issue-7-old");
    const older = join(dir, "old");
    git(join(dir, "main"), "worktree", "add", "-q", "-b", "factory/issue-7-new", older, "origin/main");
    writeFileSync(join(older, "x"), "x");
    git(older, "add", "x");
    Bun.spawnSync(["git", "commit", "-qm", "newer", "--date", "2030-01-01T00:00:00Z"], {
      cwd: older,
      env: { ...gitEnv(), GIT_COMMITTER_DATE: "2030-01-01T00:00:00Z" },
    });
    git(older, "push", "-q", "origin", "HEAD:refs/heads/factory/issue-7-new");
    const agent = agentWorktree();
    expect(wip(agent, "resume", "7").json).toMatchObject({ branch: "factory/issue-7-new" });
    merged = ["factory/issue-7-new"];
    expect(wip(agent, "resume", "7").json).toMatchObject({ branch: "factory/issue-7-old" });
  });

  test("when it cannot tell whether the branch merged it stops instead of guessing", () => {
    earlierAttempt("factory/issue-7-foo");
    ghFails = true;
    const result = wip(agentWorktree(), "resume", "7");
    expect(result.exit).toBe(1);
    expect(result.json).toHaveProperty("error");
  });

  test("asked again over commits that are on no branch, it keeps them instead of moving away", () => {
    earlierAttempt("factory/issue-7-foo");
    const agent = agentWorktree();
    expect(wip(agent, "resume", "7").exit).toBe(0);
    const unpushed = commit(agent, "step-2.ts");
    expect(wip(agent, "resume", "7").exit).toBe(1);
    expect(git(agent, "rev-parse", "HEAD")).toBe(unpushed);
    expect(wip(agent, "push", "factory/issue-7-foo").exit).toBe(0);
    expect(wip(agent, "resume", "7").json).toEqual({ branch: "factory/issue-7-foo", sha: unpushed });
  });

  test("a ticket number that is not a number is refused", () => {
    expect(wip(agentWorktree(), "resume", "7*").exit).toBe(1);
    expect(wip(agentWorktree("b"), "resume").exit).toBe(1);
  });
});

describe("wip-branch push", () => {
  test("a new ticket's first push creates its branch on origin from a detached HEAD", () => {
    const agent = agentWorktree();
    const tip = commit(agent, "step-1.ts");
    expect(wip(agent, "push", "factory/issue-7-foo").exit).toBe(0);
    expect(originTip("factory/issue-7-foo")).toBe(tip);
  });

  test("updates the resumed branch even though HEAD is detached or carries another local name", () => {
    earlierAttempt("factory/issue-7-foo");
    const named = join(dir, "named");
    git(join(dir, "main"), "worktree", "add", "-q", "-b", "t3/some-thread", named, "origin/main");
    expect(wip(named, "resume", "7").exit).toBe(0);
    const tip = commit(named, "step-2.ts");
    expect(wip(named, "push", "factory/issue-7-foo").exit).toBe(0);
    expect(originTip("factory/issue-7-foo")).toBe(tip);
    // No new remote branch named after the local one (what `git push -u origin HEAD` made).
    expect(originBranches()).toEqual(["factory/issue-7-foo", "main"]);
  });

  test("a push that would overwrite newer remote work is refused and changes nothing", () => {
    const first = earlierAttempt("factory/issue-7-foo");
    const agent = agentWorktree();
    const stale = commit(agent, "unrelated.ts");
    const result = wip(agent, "push", "factory/issue-7-foo");
    expect(result.exit).toBe(1);
    expect(originTip("factory/issue-7-foo")).toBe(first.tip);
    expect(originTip("factory/issue-7-foo")).not.toBe(stale);
  });

  test.each(["main", "feature/x", "factory/issue-x-foo", "factory/issue-7-", "factory/issue-7-a b", "refs/heads/factory/issue-7-a", ""])(
    "refuses %p, which is not a ticket branch",
    (branch) => {
      const agent = agentWorktree();
      commit(agent, "a.ts");
      expect(wip(agent, "push", branch).exit).toBe(1);
      expect(originBranches()).toEqual(["main"]);
    },
  );
});

// The commands as the implementer receives them: taken from the brief tt-implement v3 renders, run in real worktrees
// while the earlier attempt's worktree still holds the branch, and the handoff opened by the workflow against the same
// origin. The temporary repository has no factory folder, like a work-in-progress branch older than the script.
describe("the brief's own commands, replayed", () => {
  const TICKET = { number: 7, url: "https://github.com/o/r/issues/7", title: "t" };
  const handoff = (branch: string | null) => ({ outcome: "done", value: { branch, title: "t", body: "b", summary: "s" } });
  const implement = (attempt: unknown) =>
    runWorkflow("tt-implement", 3, TICKET, {
      attempt,
      respond: (call: Call) => {
        if (call.command === "git") return git(join(dir, "main"), ...call.args);
        if (call.command === "gh" && call.args[1] === "view") return "[]";
        if (call.command === "gh" && call.args[1] === "create") return "https://github.com/o/r/pull/1";
        return undefined;
      },
    });
  const briefOf = async () => (await implement(handoff(null))).briefs[0];
  /** The `bun <script> <command> <argument>` the brief spells out, run in `cwd`. */
  const follow = (brief: string, command: "resume" | "push", cwd: string, branch = "") => {
    const found = new RegExp(`\`bun (\\S+/wip-branch\\.ts) ${command} ([^\`]+)\``).exec(brief);
    if (!found) throw new Error(`the brief has no ${command} command`);
    expect(found[1]).toBe(join(factoryDir, "scripts", "wip-branch.ts"));
    return run(cwd, found[1], [command, found[2].replace("<branch>", branch)]);
  };
  const named = (name: string) => {
    const path = join(dir, name);
    git(join(dir, "main"), "worktree", "add", "-q", "-b", `t3/${name}`, path, "origin/main");
    return path;
  };

  test.each([
    ["a detached checkout", () => agentWorktree()],
    ["a differently named local branch", () => named("other-name")],
    [
      "a local branch that tracks origin/main",
      () => {
        const path = named("tracking");
        git(path, "branch", "--set-upstream-to=origin/main");
        return path;
      },
    ],
  ])("from %s, with the branch still attached elsewhere: resume, checkpoint and hand off the same branch", async (_name, make) => {
    const { held } = earlierAttempt("factory/issue-7-foo");
    const brief = await briefOf();
    const cwd = make();
    expect(follow(brief, "resume", cwd).json).toMatchObject({ branch: "factory/issue-7-foo" });
    const tip = commit(cwd, "step-2.ts");
    expect(follow(brief, "push", cwd, "factory/issue-7-foo").exit).toBe(0);
    expect(originBranches()).toEqual(["factory/issue-7-foo", "main"]);
    expect(originTip("factory/issue-7-foo")).toBe(tip);
    expect(git(held, "branch", "--show-current")).toBe("factory/issue-7-foo");

    const opened = await implement(handoff("factory/issue-7-foo"));
    expect(opened.result).toEqual({ prUrl: "https://github.com/o/r/pull/1" });
    const create = opened.calls.find((c) => c.command === "gh" && c.args[1] === "create")!;
    expect(create.args[create.args.indexOf("--head") + 1]).toBe("factory/issue-7-foo");
  });

  test("T3's automatic retry (same brief) and the next dispatch each continue from what was last pushed", async () => {
    const brief = await briefOf();
    const first = agentWorktree("first");
    expect(follow(brief, "resume", first).json).toEqual({ branch: null });
    const one = commit(first, "step-1.ts");
    expect(follow(brief, "push", first, "factory/issue-7-foo").exit).toBe(0);

    const retry = agentWorktree("retry");
    expect(follow(brief, "resume", retry).json).toEqual({ branch: "factory/issue-7-foo", sha: one });
    const two = commit(retry, "step-2.ts");
    expect(follow(brief, "push", retry, "factory/issue-7-foo").exit).toBe(0);

    const later = await briefOf();
    expect(later).toBe(brief);
    expect(follow(later, "resume", agentWorktree("later")).json).toEqual({ branch: "factory/issue-7-foo", sha: two });
  });

  test("a handoff naming a branch that is not on origin opens no PR", async () => {
    commit(named("local-only"), "step-1.ts");
    const opened = await implement(handoff("factory/issue-7-foo"));
    expect(opened.failed).toContain("factory/issue-7-foo is not on origin");
    expect(opened.calls.some((c) => c.command === "gh" && c.args[0] === "pr")).toBe(false);
  });
});
