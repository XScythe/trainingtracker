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
3. Use `bun run check:quick` while working and `bun run check` once before pushing: it is green, and `bun factory/scripts/pr-body-check.ts <pr-number>` prints `"ok":true`. Commit with a message naming the findings fixed, and push to the same branch.

Do the work yourself: start no subagents (the workflow reads your result when your turn ends).

When a finding is wrong or needs a human decision, do not change code for it: fix the other findings, then post one PR comment that a reader who has not seen the review can decide from, and submit the result as disputed. In the comment, one section per disputed finding:

```markdown
<!-- factory:dispute round={{round}} -->

### Disputed: <the finding, in a few words>

- **The finding asks:** <what the reviewer wants changed, in your own words>
- **Why I dispute it:** <the concrete reason, with evidence: file:line, a command and its output, a test, a doc or ADR>
- **If you accept the dispute:** <what stays as it is, and what that means for the app or the factory>
- **To fix it anyway:** <what the change would be and what it costs or breaks>
```

End with a **Fixed this round** list naming the other findings. When the result asks for `disputes`, return each section's four parts there (`finding`, `why`, `ifAccepted`, `ifFixed`) and the comment's URL as `commentUrl`.
