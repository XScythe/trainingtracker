// The implementer's work-in-progress branch: find the one an earlier attempt pushed, and push to it. The agent runs it
// in its own worktree, which is detached at origin/main, may carry any local branch name, and cannot check out a branch
// another worktree still holds. So both commands decide from origin's own refs and never from a local branch name.
// A retry of an agent step starts a new attempt with the brief of the first, so the answer is read when the agent asks,
// never baked into the brief.
//   resume <issue>   Moves this worktree (detached) to the tip of the newest unmerged `factory/issue-<issue>-*` branch
//                    on origin, if there is one. Prints {"branch": <name>, "sha": <tip>} or {"branch": null}.
//   push <branch>    Pushes HEAD to `refs/heads/<branch>` on origin by explicit refspec, so a detached HEAD or another
//                    local name updates that branch and creates no other. Refuses a push that is not a fast-forward.
// The brief runs the root checkout's copy by absolute path, so a work-in-progress branch older than this script works.
// Usage (in the agent's worktree): bun <root>/factory/scripts/wip-branch.ts resume <issue-number> | push <factory/issue-N-slug>
import { print, runIn } from "./lib";

const git = (args: string[]) => runIn(process.cwd(), ["git", ...args]);
const fail = (error: string): never => {
  print({ error });
  process.exit(1);
};

const BRANCH = /^factory\/issue-\d+-[A-Za-z0-9._-]+$/;

/** The unmerged branch of this ticket to continue, or null. A merged branch stays on origin and is finished work. */
function resume(issue: string): { branch: string; sha: string } | null {
  if (!/^\d+$/.test(issue)) return fail(`not an issue number: ${issue}`);
  const listed = git(["ls-remote", "--heads", "origin", `refs/heads/factory/issue-${issue}-*`]);
  if (!listed.ok) return fail(`git ls-remote failed: ${listed.err}`);
  const heads = listed.out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", ref = ""] = line.split("\t");
      return { sha, branch: ref.replace(/^refs\/heads\//, "") };
    });
  const open: { branch: string; sha: string; time: number }[] = [];
  for (const head of heads) {
    const prs = runIn(process.cwd(), ["gh", "pr", "list", "--head", head.branch, "--state", "merged", "--json", "url", "--jq", "length"]);
    if (!prs.ok) return fail(`cannot tell whether ${head.branch} merged: ${prs.err}`);
    if (prs.out === "0") {
      // By ref, not by sha: the tip as it is on origin now, from any server.
      const fetched = git(["fetch", "--quiet", "origin", `refs/heads/${head.branch}`]);
      if (!fetched.ok) return fail(`git fetch ${head.branch} failed: ${fetched.err}`);
      const sha = git(["rev-parse", "FETCH_HEAD"]).out;
      open.push({ branch: head.branch, sha, time: Number(git(["log", "-1", "--format=%ct", sha]).out) });
    }
  }
  const newest = open.sort((a, b) => b.time - a.time)[0];
  if (!newest) return null;
  // Asked again in a worktree that has committed since: moving would leave those commits on no branch.
  const kept =
    git(["merge-base", "--is-ancestor", "HEAD", newest.sha]).ok || git(["for-each-ref", "--contains", "HEAD", "--count=1"]).out !== "";
  if (!kept) return fail(`HEAD has commits that are on no branch: push them (push ${newest.branch}) before resuming`);
  const moved = git(["switch", "--detach", newest.sha]);
  if (!moved.ok) return fail(`git switch --detach ${newest.sha} failed: ${moved.err}`);
  return { branch: newest.branch, sha: newest.sha };
}

function push(branch: string): void {
  if (!BRANCH.test(branch)) fail(`not a ticket branch (factory/issue-<n>-<slug>): ${branch}`);
  const pushed = git(["push", "--no-verify", "origin", `HEAD:refs/heads/${branch}`]);
  if (!pushed.ok) fail(`git push to ${branch} failed (fetch it again with resume if another attempt pushed): ${pushed.err}`);
  print({ branch, sha: git(["rev-parse", "HEAD"]).out });
}

const [command, argument = ""] = process.argv.slice(2);
if (command === "resume") print(resume(argument) ?? { branch: null });
else if (command === "push") push(argument);
else fail("usage: wip-branch.ts resume <issue-number> | push <factory/issue-N-slug>");
