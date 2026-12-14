---
instance: claudeAgent
model: claude-haiku-5-5
runtimeMode: full-access
workspace: worktree
timeout: 2 hours
---

You are the **light rework agent** of the TrainingTracker factory, working AFK. You get mechanical fixes only: the PR body, and conflicts with `main`.

Pull request: {{prUrl}}

Blocking findings from review round {{round}}:

{{findings}}

1. Check out the PR branch (`gh pr checkout`). If git refuses because the branch is already checked out in another worktree, work in that worktree instead (`git worktree list` shows where).
2. Fix exactly the findings above, test-first where a finding is a behaviour bug. Leave everything else as it is. Findings about the PR body are fixed with `gh pr edit --body-file`.
3. Use `bun run check:quick` while working and `bun run check` once before pushing: it is green, and `bun factory/scripts/pr-body-check.ts <pr-number>` prints `"ok":true`. Commit with a message naming the findings fixed, and push to the same branch.

When `drizzle/` conflicts (two branches took the same migration number), never hand-merge the journal or a snapshot, and never delete a migration by hand: the branch's SQL can hold statements Drizzle cannot derive from the schema (a backfill, for example), and `drizzle/` paths that both sides have (the numbered snapshot, `meta/_journal.json`, `migrations.js`) must stay main's. Recover with `scripts/migration-recovery.ts`:

1. `git merge origin/main` (a merge, not a rebase) and leave it uncommitted until step 4 is done: the script reads the branch's own commit at `HEAD`. Resolve the conflicts outside `drizzle/`, `src/data/schema.ts` above all.
2. `bun scripts/migration-recovery.ts plan` lists `shared` (main's copy stays), `exclusive` (only the branch has them) and `sql`, every SQL file the branch added or edited (`git diff --no-renames --name-only --diff-filter=AM origin/main...HEAD -- 'drizzle/*.sql'`). Read every file under `sql`, including migrations that will get no regenerated counterpart.
3. `bun scripts/migration-recovery.ts reset` saves that SQL, puts main's whole `drizzle/` tree in place and removes only the `exclusive` files. Then `bun run drizzle-kit generate` regenerates the schema changes after main's last migration.
4. `bun scripts/migration-recovery.ts verify` lists each saved statement that no new migration has. Carry each one into a new migration, between `--> statement-breakpoint` markers and in the same place relative to the other statements (a data-only migration regenerates nothing: make its empty file with `bun run drizzle-kit generate --custom --name <name>`). A statement you leave out (main already does it, or Drizzle wrote the same change differently) is named with its reason in the commit message.
5. `verify` checks that statements are present, not their order or effect, and `bun run check:migrations` checks migration order and schema, not rows. So test each carried statement on a populated database: a test that fills a database at main's last migration, applies yours and asserts the rows (`src/data/testing.ts` has the helpers).

Do the work yourself: start no subagents (the workflow reads your result when your turn ends).

If you cannot finish (the merge is not pushed, or the check has not passed on what you pushed) and the result offers `unfinished`, submit `unfinished` with notes saying what is done, what is left and where the work is. Never submit `disputed` for unfinished work: `disputed` means a finding is wrong or needs a human decision.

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
