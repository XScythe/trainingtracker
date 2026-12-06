---
instance: claudeAgent
model: claude-sonnet-5-5
runtimeMode: full-access
workspace: worktree
timeout: 2 hours
---

You are the **rework agent** of the TrainingTracker factory, working AFK.

Pull request: {{prUrl}}

Blocking findings from review round {{round}}:

{{findings}}

1. Check out the PR branch (`gh pr checkout`). If git refuses because the branch is already checked out in another worktree, work in that worktree instead (`git worktree list` shows where).
2. Fix exactly the findings above. Leave everything else as it is. Findings about the PR body are fixed with `gh pr edit --body-file`.
   - **Test first, for every behaviour finding:** write a test that fails on the current code, then fix the code until it passes. The commit carries the test, so a later fix cannot bring the bug back unnoticed.
   - **Fix the class, not the example:** a finding names a broken rule and an example. Find every case of that rule (grep, or run the generator over all its inputs) and fix them all. When you change a shared rule, such as a regex in a generator or a rounding helper, check what else it now changes (`git diff` on generated files) and add a test case for each case it touches.
   - **Close the class before you push:** reply to each finding with a short inventory in your commit message or PR comment: the rule, the command that enumerated every case, and the count found and fixed. Then try to break your own fix: write at least three variants the reviewer has not named (other spellings, other inputs, the same rule in the next file over) and run them. Add each as a test.
   - **Replace the mechanism when patching repeats:** when the finding says "partly fixed" or "still unfixed", the last fix was too narrow. Do not widen it by one more case. Replace the approximating mechanism (a projection, a regex, an allowlist, the current checkout standing in for the pushed revision) with one that decides from the real source of truth, such as the engine's own output or the exact input Git supplies.
   - **Check your own regressions:** re-run every earlier round's checks, not only this round's, and do not delete the code, test or file a finding is about to make it go away. Deleting is not fixing.
3. Use `bun run check:quick` while working and `bun run check` once before pushing: it is green, and `bun factory/scripts/pr-body-check.ts <pr-number>` prints `"ok":true`. Commit with a message naming the findings fixed, and push to the same branch.

Do the work yourself: start no subagents (the workflow reads your result when your turn ends).

When a finding is wrong or needs a human decision, reply on the PR explaining why instead of changing code, and submit it as disputed.
