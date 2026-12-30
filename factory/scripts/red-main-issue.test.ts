import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Gh } from "../../scripts/ci/open-issue";
import { reportRedRun } from "../../scripts/ci/red-main-issue";

type Issue = { number: number; title: string; author: string; state: string; comments: string[]; pullRequest?: true };

/** A stand-in for `gh`: a run whose journey 1 failed, and the repository's issues. */
const fakeRepo = (issues: Issue[] = []) => {
  const gh: Gh = (args, input = "") => {
    const path = args.at(-1) ?? "";
    if (args[0] === "api" && path.includes("/jobs")) {
      const job = (name: string, conclusion: string | null) => ({ name, conclusion, html_url: `https://x/${name.replace(" ", "-")}` });
      return JSON.stringify([
        { jobs: [job("plan", "success"), job("journey 1", "failure")] },
        { jobs: [job("skipped one", "skipped"), job("alert", null)] },
      ]);
    }
    if (args[0] === "api") {
      const query = new URL(`https://x/${path}`).searchParams;
      const listed = issues.filter((i) => i.author === query.get("creator") && i.state === query.get("state"));
      return JSON.stringify([listed.map((i) => ({ number: i.number, title: i.title, ...(i.pullRequest && { pull_request: {} }) }))]);
    }
    if (args[1] === "create") {
      const title = args[args.indexOf("--title") + 1] ?? "";
      issues.push({ number: issues.length + 100, title, author: "github-actions[bot]", state: "open", comments: [input] });
      return "";
    }
    if (args[1] === "comment") {
      issues.find((i) => i.number === Number(args[2]))?.comments.push(input);
      return "";
    }
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { gh, issues };
};
const run = { workflow: "maestro", id: "7", event: "schedule", commit: "0123456789", url: "https://x/runs/7" };
const TITLE = "CI is red on main: maestro";
const issue = (changes: Partial<Issue> = {}): Issue => ({
  number: 5,
  title: TITLE,
  author: "github-actions[bot]",
  state: "open",
  comments: [],
  ...changes,
});

describe("a red run on main", () => {
  test("opens an issue naming the failed jobs, the run and what started it", () => {
    const repo = fakeRepo();
    reportRedRun(run, repo.gh);
    expect(repo.issues).toHaveLength(1);
    expect(repo.issues[0]?.title).toBe(TITLE);
    const body = repo.issues[0]?.comments[0] ?? "";
    for (const part of ["https://x/runs/7", "`schedule`", "0123456", "[journey 1](https://x/journey-1): failure"])
      expect(body).toContain(part);
    for (const other of ["plan", "skipped one", "alert"]) expect(body).not.toContain(other);
  });

  test("adds to the open issue of its workflow", () => {
    const repo = fakeRepo([issue()]);
    reportRedRun(run, repo.gh);
    expect(repo.issues).toHaveLength(1);
    expect(repo.issues[0]?.comments).toHaveLength(1);
  });

  test.each<[string, Partial<Issue>]>([
    ["a closed one", { state: "closed" }],
    ["another workflow's", { title: "CI is red on main: check" }],
    ["somebody else's", { author: "someone" }],
    ["a pull request", { pullRequest: true }],
  ])("never adds to %s", (_name, changes) => {
    const repo = fakeRepo([issue(changes)]);
    reportRedRun(run, repo.gh);
    expect(repo.issues).toHaveLength(2);
    expect(repo.issues[0]?.comments).toEqual([]);
  });
});

// A job added to one of these workflows and left out of `needs` could fail unseen.
test.each(["check", "maestro", "mutation"])("%s.yml reports a failure of any of its jobs on main", (name) => {
  const file = readFileSync(join(import.meta.dir, `../../.github/workflows/${name}.yml`), "utf8");
  const { jobs } = Bun.YAML.parse(file) as { jobs: Record<string, { needs?: string | string[]; if?: string }> };
  const { alert, ...others } = jobs;
  expect([alert?.needs].flat().toSorted()).toEqual(Object.keys(others).toSorted());
  expect(alert?.if).toBe("failure() && github.ref == 'refs/heads/main'");
});
