# The TrainingTracker factory

A system of agents that turns tickets into merged code for this repo. Layout follows Ben Holmes's _factory as code_ (Warp); the vocabulary and the brakes follow Matt Pocock's `software-factory` skill; each agent's work follows his engineering skills. Why it runs on T3 Workflows: `docs/adr/0002-factory-as-code-on-t3-workflows.md`.

```
factory/
├── factory.json        throttles, auto-merge switch, budgets
├── agents/<name>/      one agent.md per agent: frontmatter = model + runner, body = brief
├── scorers/<name>/     LLM-as-judge rubrics for the nightly sample
├── scripts/            deterministic checks (no LLM): ready tickets, risk checklist, metrics, budget
├── skills/             vendored skills every agent can load (.agents/skills points here)
└── workflows/          the Foreman: T3 workflow definitions, symlinked into ~/.t3/workflows/
```

## Services

| Slot                   | Product                                                        |
| ---------------------- | -------------------------------------------------------------- |
| Ticket tracker         | GitHub Issues, `XScythe/trainingtracker`                       |
| Ticket source          | Humans, `/to-spec` + `/to-tickets`, the nightly budget check   |
| Git host               | GitHub (public repo: Actions minutes are free)                 |
| Orchestrator           | T3 Workflows on the always-on VM                               |
| Runner                 | T3 agent threads in fresh worktrees of `origin/main` on the VM |
| Observability platform | None: T3's run pages and agent threads suffice                 |

## Tasks

| Task           | Trigger                             | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Triggers next                  | Human re-enters                                                                                               | Stops duplicate work                          |
| -------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Triage**     | Issue opened without a state label  | `triage` agent explores, verifies, comments a brief                                                                                                                                                                                                                                                                                                                                                                                                                                              | Dispatch, once labelled        | Picks the state in **Needs you**                                                                              | Skips issues that already carry a state       |
| **Dispatch**   | Events, hourly backstop             | Lists unassigned, unblocked `ready-for-agent` tickets; starts implements                                                                                                                                                                                                                                                                                                                                                                                                                         | Implement                      | Flips `dispatchEnabled`                                                                                       | Throttle + assignee claim + run key per issue |
| **Implement**  | Dispatch                            | `implementer` builds the ticket via `implement`/`tdd`, opens a PR                                                                                                                                                                                                                                                                                                                                                                                                                                | Review (by the PR opening)     | Escalation: `ready-for-human` on the ticket                                                                   | Assignee claim                                |
| **Review**     | PR opened, or `tt-rereview` by hand | `pr-body-check.ts` (fixes go to `rework`), then `reviewer` → `rework`, up to 3 rounds; round 1 runs on GPT-6.2 Sol (other model family), rounds 2+ verify only the rework diff on `review.laterRounds` (Opus); small PRs outside protected paths (`review-size.ts`) get one light round; docs-only PRs skip review and risk agents (body check, CI, merge question with risk `unrated`; each head is sized again before the question, and one that is no longer docs only is reviewed and rated) | Risk                           | **Needs you** escalation question: rework (with guidance), skip-review, or hold                               | One run per opened PR                         |
| **Risk/merge** | Review passed and checks settled    | `risk-checklist.ts`, then `risk` agent (`merge-risk`); after a merge, pull the root checkout and redeploy a changed workflow file                                                                                                                                                                                                                                                                                                                                                                | Auto-merge only when allowed   | **Needs you** merge question: merge, rework (the reason goes to a rework agent and the run continues) or hold | Part of the review run                        |
| **Nightly**    | 03:30 daily                         | Sync main, prune landed worktrees, storage budget, score 20% of merged PRs, gated retro                                                                                                                                                                                                                                                                                                                                                                                                          | Retro PR (always human-merged) | Reviews the retro PR                                                                                          | One run per day                               |

The **retro gate** spends nothing unless something failed: `metrics.ts` (free) must trip or a sampled score must fail, then the free `retro-gate` model must agree, before the paid `retro` agent runs.

## Brakes and throttles

This section states what the newest version of each workflow does. Why a rule exists, and what older versions did, is in the commit that added it.

### Checks and reviews

- **Automated checks**: lint, typecheck and tests run on the VM before every push. However many runs check at once, their heavy steps share three machine-wide places (`inPlace` in `scripts/check.ts`), the tests start only once the cheap checks pass, and a test file whose inputs already passed on this machine is not run again (`scripts/reached-tests.ts`). CI runs everything.
- **Drafts**: the implement workflow, not the agent, opens each PR, as a draft (`open-pr`), and the PR stays one while the review loop runs, so rework pushes start no GitHub Actions. The review run marks it ready when review is done; only then do `check` and the Maestro journey run, and a newer push cancels the run it supersedes. Open factory PRs by hand as drafts too. Don't push to a PR while its review run is active: answer the run's escalation or merge question instead.
- **Automated review**: a separate run, on a different model family, reads the diff cold.
- **Disputes**: a rework that disputes a finding posts a `<!-- factory:dispute` comment, and the escalation question names each one. `accept-dispute` posts the ruling and the next round reviews the rest with those findings settled; a light review has no next round and goes on to checks and the merge question. A dispute that names no finding is asked without `accept-dispute`.
- **Human review**: auto-merge ships **disabled** (`autoMerge.enabled: false`). Turn it on after `enableAfterCleanPrs` PRs have merged with no human fix, and after review re-runs on heads pushed by a CI fix or a human-feedback rework (today those reach the merge question without another reviewer round). Even then it only merges PRs that pass the deterministic checklist (no protected paths, ≤ `maxChangedLines`, checks green) **and** the risk agent's "low". Changes to `factory/` always wait for a human merge.

### How much runs at once

- Two implementations at a time (`maxParallelImplementations: 2`), for the host's 6 cores and 12 GB and for the Claude subscription. No ticket starts while the host is overloaded (`host.ts`: 1-minute load over twice the cores, or under 1 GB of RAM available).
- Two review-side agents at a time: each review, rework, CI-fix, conflict and risk agent holds one of two places in the `tt-review` pool, only while it works. A run waiting on CI or on an answer holds none.
- A ticket whose implement runs fail in a row backs off (`ready-tickets.ts`): the wait doubles from 10 minutes up to 4 hours.
- Dispatch is started by events: a merge, an implement run ending (`tt-wake`, a minute later), a usage-limit reset and `pause.ts off`. Its hourly tick backs these up, for a ticket a human labels `ready-for-agent`.
- T3 can resume an agent turn after its run has failed. So each dispatch first runs `live-implementers.ts`, which stops every factory thread no live run owns, then counts active implement runs plus the implementer threads it could not confirm stopped. If it cannot list the threads, dispatch starts nothing.

### Usage limits and stalls

- A spent Claude usage limit pauses dispatch until it resets. `usage-limit.ts` records the reset time in `tt/limited-until`, only from a failed Claude factory thread whose last message is the provider's own notice and whose T3 failure reason names a rate limit. An implement run that hit the limit does not grow its ticket's back-off.
- `tt-reap` ticks every 2 minutes, paused or not. It sweeps (`live-implementers.ts`, `usage-limit.ts`) after a T3 server restart, 30 minutes after the last sweep, when a reset or a dispatch asked for one, and again while the last sweep was not `settled` (something could not be read or recorded, or a thread was left live). Ticks with nothing to do end as skipped, which T3 leaves off the workflows page.
- Each sweep resumes the runs a reset limit paused (`resume-limited.ts`) and those a silent stall paused, up to three times (`silent-stall.ts`: the thread failed without one reply, and Claude has answered some turn since). A run paused for any other reason, or on no PR (triage, nightly), waits for a human: `t3 workflow resume`.
- Each sweep also cancels the review runs that wait or are paused on a PR merged or closed outside them, 10 minutes after it closed (`end-closed-reviews.ts`). This runs while the factory is paused too, so PRs merged by hand meanwhile leave no reviews behind.

### Work in progress and long commands

- The implementer pushes after each green step (`wip-branch.ts push`), and every attempt first asks `wip-branch.ts resume` for the ticket's newest unmerged `factory/issue-N-*` branch and continues from it. The branch is never decided in the brief: T3 retries a failed step with the brief from the first attempt.
- The implement workflow refuses a handoff whose branch is not on origin. `branch: null` is an escalation only when the ticket carries `ready-for-human`, otherwise a failed run.
- The agents that run the full check or push (the implementer and the four rework agents) have `quiet: 2 hours`, and their brief tells them to run a long command in the background, call `t3_background_wait` and end the turn without submitting. Without `quiet`, T3 asks for the result as soon as the turn ends. Every other agent runs its commands in the foreground.
- Every agent that pushes to a PR branch starts from the head GitHub has, detached in its own worktree (`{{checkout}}` in its brief): never `gh pr checkout`, never another agent's worktree.

### Conflicts with `main`

- A PR that conflicts is resolved while still a draft, and again right before it is merged, so CI runs on the resolved branch.
- `merge-main.ts` goes first, with no agent. In a temporary worktree it merges `origin/main` and handles only conflicts that need no judgement: `bun.lock` (regenerated), `package.json` (key by key), import lists, and lines both sides only added at the same place. It runs the full check, pushes without force and comments `factory:merge-main`.
- Anything else (both sides edited the same lines, `drizzle/`, a deleted, renamed or binary file, a red check) goes to `rework-light`. An agent that stops before pushing answers `unfinished` and gets one more go.
- A conflict no agent resolved is posted as a `factory:conflict-unresolved` comment and asked about (**Needs you**): `retry` (a fresh agent; your reason guides it), `resolved` (you merged `main` and pushed) or `hold` (`ready-for-human`, run stopped; resume with `t3 workflow start tt-rereview`).
- Checks that two CI fixes leave red, or that a CI fix disputes, are asked about the same way, in a `factory:red-checks` comment.

### What a changed head costs

`pr-edits.ts` decides from the commits whether a new head makes the same edits as the last rated one: the same paths, each file byte for byte the new merge base with the rated edits applied. When it cannot tell, it says they differ.

- Same edits: the risk rating is kept, and so is a merge answer when checks are green (`factory:kept-merge-answer`).
- Changed edits: the head is sized, reviewed and rated again, and an earlier merge answer no longer counts. A docs-only PR has no reviewer, and asks again.

## Operating it

- Install: enable **Settings → Labs → Workflows**, then `ln -sfn "$PWD/factory/workflows/trainingtracker-factory.ts" ~/.t3/workflows/`. Check with `t3 workflow list`. T3 watches `~/.t3/workflows/`, not the link's target: after pulling factory changes by hand, re-run the `ln -sfn` so they reload (the nightly sync does this itself).
- Deploy factory changes with `bun factory/scripts/deploy.ts`: it re-links the root checkout's workflow file, fails (and opens a `ready-for-human` issue) unless T3 registers every version, then starts a dispatch. Every merge through `tt-review` (and the nightly) runs `sync.ts`: it pulls the root checkout and schedules `deploy.ts` when the workflow file changed. Both hold one lock (`~/.t3/tt-reconcile.lock`, flock), so overlapping merges, the nightly and a manual deploy take turns; a pull that still fails fails the step, and `t3 workflow resume` runs it again. `bun factory/scripts/status.ts` keeps three things apart: `live` (T3's own newest registration report, checked against the link and the versions main's file defines), `lastVerifiedDeploy` (the `~/.t3/tt-deployed.json` stamp `deploy.ts` writes, a record only), the root checkout and open runs, and the host: its load, every live factory agent thread with its owning run (or `orphan`), worktree and process count, and live implementer threads against the cap; a command that fails shows as `unknown`, and `verdict` is `ok` only when everything was checked live. `bun run factory:check` loads the file with a stub T3 and checks that only the newest version of each workflow has triggers.
- `factory/bin/gh` strips gh's multi-line "gh event listen" hint from non-interactive stderr. It is installed as `~/.local/bin/gh`, and a systemd drop-in (`~/.config/systemd/user/t3code.service.d/path.conf`) puts `~/.local/bin` first on T3's `PATH`, so agents get it after T3 restarts.
- Repo watchdog: an OpenCode automation (`Repo config watchdog`, every 5 minutes) resets `core.bare` and `core.hooksPath` on the shared clone if anything sets them, and logs to `~/.t3/tt-watchdog.log`.
- PR guard (`factory/scripts/pr-guard.ts`, `prGuard` in `factory.json`): `check` fails a PR that deletes more than 100 files or 20% of the repo, or has commits by an author outside `allowedAuthorEmails`. An intended mass deletion gets the `large-deletion-ok` label from a human. The merge question shows lines changed, files deleted and any guard problem, and guard problems block auto-merge.
- Pause everything: `bun factory/scripts/pause.ts on` (and `off`, `status`). While paused, dispatch starts no tickets, the nightly job does nothing, and review runs wait at their start (`tt-reap` ends those whose PR is merged or closed meanwhile); nothing in the repo changes. Agents already running finish their current step: to stop them now, `t3 workflow cancel <run>` too. To switch the factory off entirely, turn off **Settings → Labs → Workflows**.
- Models: each agent's model is in its `agent.md`; Claude agents run on the Claude subscription through T3's `claudeAgent` instance. Review round 1 runs on GPT-6.2 Sol through Copilot (OpenCode), so a different model family reads the diff cold; later rounds run on `review.laterRounds` in `factory.json` (Opus). `spend.ts` reads OpenCode sessions, so it covers only review round 1. `review.lightModel` is read only by old review versions; delete it once `origin/main`'s workflow file no longer registers them (`review-models.test.ts` runs every version against the config).
- Which rework agent runs: `rework` fixes review findings and CI failures, test first and for the whole class of each finding; `rework-human` carries a human's words; `rework-light` does PR bodies and conflicts with `main`, and nothing that changes behaviour. A review rework posts a class inventory that `rework-inventory.ts` checks against the round and the pushed head. An incomplete one goes back once to `rework-inventory`; one that still fails is named in the merge question. CI rework and `rework-human` owe none.
- Spend: the nightly metrics report it per workflow step (`metrics.ts`); a day over `retroThresholds.dailyCostUsd` trips the retro.
- Answer questions: **Open workflows → Needs you**, or `t3 workflow questions`.
- Changing a workflow body: bump its `version` and keep the old definition until its runs finish. The review and nightly bodies take a per-version `features` object for this: register the new version with the new flags and leave the old call in place; delete the old call once `t3 workflow list` shows none of its runs open.
- CI's `factory` job runs `factory:check` beside the `check` job, which skips it (`TT_CHECK_SKIP`): every factory script test, four files at a time, and `check-workflows.ts`, which fails on two steps that can share a name in one run, or a T3 name used without being taken from `T3`. T3 itself only reports these when a run reaches them. A local check runs `factory:changed` (`docs/agents/owned-by-tooling.md`): the test files whose inputs the branch changed, then `check-workflows.ts`. `factory/test-inputs.json` lists each test's inputs; a test that starts reading another file fails in its copy until its entry names it, and a test that loops over files or passes when one is missing needs them listed, since nothing else will say so.
- Reloading by hand: T3 resolves the symlink once per process, so pointing it at a different file (another worktree) still loads the root checkout's copy. Edit or pull in the root checkout, then run `bun factory/scripts/deploy.ts` (it takes the reconcile lock; a bare `ln -sfn` races a post-merge sync). T3 skips a file whose text it has already seen; if a reload is ignored, `rm` the link, wait a few seconds, and link it again.
- Swapping a model: edit the agent's frontmatter; compare before and after with the nightly scores.

## Devices

The VPS has no hardware virtualization, so no Android emulator runs here; emulator journeys run in GitHub Actions. The physical phone is reachable over Tailscale with Android wireless debugging (`adb connect <phone-tailscale-ip>:<port>`), and T3's Device panel drives it through `ANDROID_HOME` (`~/Android/Sdk`, set in `~/.t3/service.env`). Wireless debugging switches off after a phone reboot or Wi‑Fi change; without it, `docs/agents/ui-evidence.md` says what evidence to give.
