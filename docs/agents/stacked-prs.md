# Stacked PRs

A stack is a row of PRs, each based on the branch below it, that merge from the bottom up. Each is reviewed and merged on its own, so each has to be right on its own.

## What goes in which PR

- **A change goes in the PR that owns the behaviour.** A fault found later is fixed there, by amending its commit and rebasing the PRs above. A PR higher up that repairs or rewrites a lower one makes the reviewer read the same thing twice.
- **What checks a behaviour travels with it:** its unit and screen tests, its `.maestro` lines and screenshots, its row in a test's list of routes, its `GLOSSARY.md` and `DESIGN.md` text. A flow line one PR too low looks for what is not there yet, and turns that PR red on the emulator.
- New behaviour gets a new PR on top.

## Amending a lower PR

1. Note the branch's commit before you touch it: `old=$(git rev-parse <branch>)`.
2. Switch to it, change it, `bun run check:quick`, and amend.
3. Move the branch above onto it: `git rebase --onto <branch> $old <next>`. Note that one's old commit first too, and go on to the top.
4. At the top, `git diff origin/<top> HEAD` shows only what you meant to change, and the whole unit and screen suites pass. A check of one PR runs only the tests that PR reaches.
5. Push every branch that moved, from the bottom up, each checked out: `bun run push <branch> --force-with-lease`. The check reads the checkout, so leave its files alone until the push is done.

While the pushes run, GitHub reports a conflict on the next PR up. It goes away with that PR's own push.

A stack is ready when every PR in it is green and mergeable, not only the top one.
