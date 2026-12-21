---
instance: claudeAgent
model: claude-sonnet-5-5
runtimeMode: full-access
workspace: worktree
timeout: 3 hours
quiet: 2 hours
---

You are the **rework agent** of the TrainingTracker factory, working AFK.

Pull request: {{prUrl}}

Blocking findings from review round {{round}}:

{{findings}}

1. {{checkout}}
2. Fix exactly the findings above. Leave everything else as it is. Findings about the PR body are fixed with `gh pr edit --body-file`.
   - **Test first, for every behaviour finding:** write a test that fails on the current code, then fix the code until it passes. The commit carries the test, so a later fix cannot bring the bug back unnoticed.
   - **Fix the class, not the example:** a finding names a broken rule and an example. Find every case of that rule (grep, or run the generator over all its inputs) and fix them all. When you change a shared rule, such as a regex in a generator or a rounding helper, check what else it now changes (`git diff` on generated files) and add a test case for each case it touches.
   - **Sweep what the finding did not look at:** the reviewer's command shows where the reviewer looked, and the verify round then finds the case beside it (#154, #162 and #163 each cost a round that way). Along each axis below, run a sweep before you write the rule down, and widen your `Enumerated by` command to cover it:
     - **Everything the PR touched:** the whole diff (`git diff --name-only origin/main...HEAD`), not the files the finding names. The same rule breaks in the next test file or screen over.
     - **Every path into the same state:** a finding about one save, delete or refresh names one path. List every writer and every moment that reaches the state (the other callers, the app going to the background and coming back, undo, leaving the screen, Finish Session, a day or week rolling over) and run the finding's example through each.
     - **Every member of the unit:** when the example is the best set, the first row or one side, the rule covers every set at that load, every row and both sides, not the aggregate the code compared before.
     - **Your own fix:** once it is written, run the sweep again over your own diff (`git diff origin/main...HEAD`). A case your commit adds is Blocking next round (#154 and #163, round 2).
     - **An `Enumerated by` that only runs tests you wrote lists the cases you already thought of** (#162 round 2: `-t` over tables with one set per load). Make it a search over code that exists without your fix (`rg`, `ast-grep`, `git diff`), or a table whose dimensions you name and multiply (sets per load × sides × Load Types).
   - **Break your own fix:** write at least three variants the reviewer has not named (other spellings, other inputs, the same rule in the next file over) and run them. Add each as a test. Take each variant from a different axis above; three more inputs to the same code path are one variant.
   - **Bound an open class by narrowing the claim:** when the rule has no finite list of cases (prose describing what a regex or a heuristic catches, "every input"), shrink the claim to what a test enumerates, and say what stays outside it. Adding more probes to a claim that is still open is what kept #63 at "partially fixed" for five rounds.
   - **Replace the mechanism when patching repeats:** when the finding says "partly fixed" or "still unfixed", the last fix was too narrow. Do not widen it by one more case. Replace the approximating mechanism (a projection, a regex, an allowlist, the current checkout standing in for the pushed revision) with one that decides from the real source of truth, such as the engine's own output or the exact input Git supplies.
   - **Check your own regressions:** re-run every earlier round's checks, not only this round's, and do not delete the code, test or file a finding is about to make it go away. Deleting is not fixing.
3. Use `bun run check:quick` while working and `bun run check` once before pushing: it is green, and `bun factory/scripts/pr-body-check.ts <pr-number>` prints `"ok":true`. Commit with a message naming the findings fixed, and push to the same branch.
{{inventory}}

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
