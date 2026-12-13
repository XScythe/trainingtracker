// pr-edits.ts as the workflow runs it, against real Git: what it prints, and that anything it cannot read is never "the
// same". Which pairs of heads count as the same edits is tested through the workflow (`rework-inventory-workflow.test.ts`).
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEPT } from "./pr-edit-cases";
import { prRepo } from "./pr-repo";

// Each case starts several processes; a loaded host (other agents' checks) makes that slow.
setDefaultTimeout(60_000);
const SCRIPT = join(import.meta.dir, "pr-edits.ts");
let pr: ReturnType<typeof prRepo>;
beforeEach(() => void (pr = prRepo(KEPT[0][1])));
afterEach(() => pr.remove());

const sh = (command: string) => pr.run({ command: "sh", args: ["-c", command] });
const prEdits = (args: string[], env = "") => {
  const out = sh(`${env} '${process.execPath}' '${SCRIPT}' ${args.map((a) => `'${a}'`).join(" ")}`);
  if (out instanceof Error) throw out;
  return JSON.parse(out) as { base: string; head: string; same: boolean };
};
const rated = () => [pr.commits.rated.base, pr.commits.rated.head];

describe("pr-edits.ts", () => {
  test("names the merge base and head to rate, then finds them the same after main was merged in", () => {
    expect(prEdits(["1"])).toEqual({ ...pr.commits.rated, same: false });
    pr.advance();
    expect(prEdits(["1", ...rated()])).toEqual({ ...pr.commits.now, same: true });
  });

  test("a rated commit that is gone is not the same", () => {
    expect(prEdits(["1", "0".repeat(40), "1".repeat(40)])).toEqual({ ...pr.commits.rated, same: false });
  });

  test.each([
    ["gh fails", "printf '#!/bin/sh\\nexit 1\\n' > ../bin/gh;"],
    ["origin cannot be reached", "git remote set-url origin /nonexistent;"],
  ])("prints nothing to rate when %s", (_what, setup) => {
    expect(prEdits(["1", ...rated()], setup)).toEqual({ base: "", head: "", same: false });
  });

  test("the host's diff settings change nothing", () => {
    pr.advance();
    const config = join(pr.root, "..", "gitconfig");
    writeFileSync(
      config,
      "[diff]\n\tnoprefix = true\n\tinterHunkContext = 20\n\talgorithm = patience\n\texternal = false\n\tcontext = 9\n[core]\n\tautocrlf = true\n[color]\n\tdiff = always\n",
    );
    expect(prEdits(["1", ...rated()], `GIT_CONFIG_GLOBAL='${config}'`).same).toBe(true);
  });

  test("fetches without moving the checkout's refs, which a post-merge sync may be pulling", () => {
    const refs = () => sh("git for-each-ref; ls .git/FETCH_HEAD 2>/dev/null; true");
    const before = refs();
    pr.advance();
    prEdits(["1", ...rated()]);
    expect(refs()).toBe(before);
  });
});
