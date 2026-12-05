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

| Task           | Trigger                               | Does                                                                                                                                                                                                                                                                                    | Triggers next                  | Human re-enters                                                                                               | Stops duplicate work                          |
| -------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Triage**     | Issue opened without a state label    | `triage` agent explores, verifies, comments a brief                                                                                                                                                                                                                                     | Dispatch, once labelled        | Picks the state in **Needs you**                                                                              | Skips issues that already carry a state       |
| **Dispatch**   | Every 10 min, and right after a merge | Lists unassigned, unblocked `ready-for-agent` tickets; starts implements                                                                                                                                                                                                                | Implement                      | Flips `dispatchEnabled`                                                                                       | Throttle + assignee claim + run key per issue |
| **Implement**  | Dispatch                              | `implementer` builds the ticket via `implement`/`tdd`, opens a PR                                                                                                                                                                                                                       | Review (by the PR opening)     | Escalation: `ready-for-human` on the ticket                                                                   | Assignee claim                                |
| **Review**     | PR opened, or `tt-rereview` by hand   | `pr-body-check.ts` (fixes go to `rework`), then `reviewer` → `rework`, up to 3 rounds; round 1 runs on GPT-6.2 Sol (other model family), rounds 2+ verify only the rework diff on `review.laterRounds` (Opus); small PRs outside protected paths (`review-size.ts`) get one light round | Risk                           | **Needs you** escalation question: rework (with guidance), skip-review, or hold                               | One run per opened PR                         |
| **Risk/merge** | Review passed and checks settled      | `risk-checklist.ts`, then `risk` agent (`merge-risk`)                                                                                                                                                                                                                                   | Auto-merge only when allowed   | **Needs you** merge question: merge, rework (the reason goes to a rework agent and the run continues) or hold | Part of the review run                        |
| **Nightly**    | 03:30 daily                           | Sync main, prune landed worktrees, storage budget, score 20% of merged PRs, gated retro                                                                                                                                                                                                 | Retro PR (always human-merged) | Reviews the retro PR                                                                                          | One run per day                               |

The **retro gate** spends nothing unless something failed: `metrics.ts` (free) must trip or a sampled score must fail, then the `retro-gate` agent must agree, before the `retro` agent runs.

## Brakes and throttles

Every accelerator here has a brake, and the throttle starts closed:

- **Automated checks**: lint, typecheck and tests run on the VM before every push. PRs stay drafts while the review loop runs, so rework pushes start no GitHub Actions; the review run marks the PR ready when review is done, and only then do `check` and the Maestro journey run (a newer push cancels the run it supersedes). Open factory PRs by hand as drafts too, and don't push to a PR while its review run is active: send changes through the run's escalation or merge question instead.
- **Automated review**: a separate run, on a different model family, reads the diff cold.
- **Human review**: auto-merge ships **disabled** (`autoMerge.enabled: false`). Turn it on after `enableAfterCleanPrs` PRs have merged with no human fix, and after review re-runs on heads pushed by a CI fix or a human-feedback rework (today those reach the merge question without another reviewer round); even then it only merges PRs that pass the deterministic checklist (no protected paths, ≤ `maxChangedLines`, checks green) **and** the risk agent's "low".
- Up to three implementations at a time (`maxParallelImplementations: 3`). A PR that conflicts with `main` goes to `rework-light` (merge `origin/main`, regenerate `bun.lock`) while still a draft, and again right before it is merged, so CI runs on the resolved branch.
- The implement workflow, not the agent, opens each PR as a draft (`open-pr`), so a factory PR never starts CI before review. Review v7 only converts a PR a human opened as non-draft; nothing is cancelled.
- Changes to `factory/` are protected: they always wait for a human merge.

## Operating it

- Install: enable **Settings → Labs → Workflows**, then `ln -sfn "$PWD/factory/workflows/trainingtracker-factory.ts" ~/.t3/workflows/`. Check with `t3 workflow list`. T3 watches `~/.t3/workflows/`, not the link's target: after pulling factory changes by hand, re-run the `ln -sfn` so they reload (the nightly sync does this itself).
- **One-time rollout to v2 of the nightly**: an existing v1 installation cannot activate v2 through the nightly pull alone. Once, by hand, pull the merge into the root checkout (even if v1 already pulled it) and recreate the symlink with the `ln -sfn` above; only then does the nightly keep it current.
- Deploy factory changes with `bun factory/scripts/deploy.ts`: it re-links the root checkout's workflow file, fails (and opens a `ready-for-human` issue) unless T3 registers every version, then starts a dispatch. The nightly runs it after pulling a changed workflow file. `bun run factory:check` loads the file with a stub T3 and checks that only the newest version of each workflow has triggers.
- `factory/bin/gh` strips gh's multi-line "gh event listen" hint from non-interactive stderr. It is installed as `~/.local/bin/gh`, and a systemd drop-in (`~/.config/systemd/user/t3code.service.d/path.conf`) puts `~/.local/bin` first on T3's `PATH`, so agents get it after T3 restarts.
- Repo watchdog: an OpenCode automation (`Repo config watchdog`, every 5 minutes) resets `core.bare` and `core.hooksPath` on the shared clone if anything sets them, and logs to `~/.t3/tt-watchdog.log`. Both were set by tests that inherited a hook's `GIT_DIR`; the pre-push hook and `scripts/check.ts` now clear those variables.
- PR guard (`factory/scripts/pr-guard.ts`, `prGuard` in `factory.json`): `check` fails a PR that deletes more than 100 files or 20% of the repo, or has commits by an author outside `allowedAuthorEmails` (a test committing into the real repo merged #43, which replaced main with four fixture files). An intended mass deletion gets the `large-deletion-ok` label from a human. The merge question shows lines changed, files deleted and any guard problem, and guard problems block auto-merge.
- Pause everything: `bun factory/scripts/pause.ts on` (and `off`, `status`). While paused, dispatch starts no tickets, the nightly job does nothing, and review runs wait at their start; nothing in the repo changes. Agents already running finish their current step: to stop them now, `t3 workflow cancel <run>` too. To switch the factory off entirely, turn off **Settings → Labs → Workflows**.
- Models: every agent except the reviewer runs on Claude Opus 5.5 through the Claude subscription (T3's `claudeAgent` instance, `instance: claudeAgent` in its `agent.md`). Review round 1 runs on GPT-6.2 Sol through Copilot (OpenCode), so a different model family reads the diff cold; later verify rounds run on `review.laterRounds` in `factory.json` (Opus). This routing is `tt-review` v8 and `tt-rereview` v7 (`laterRoundsModel`); older versions still run a light round 1 on `review.lightModel` (now Sol), which stays in `factory.json` until their runs finish, because the nightly job pulls `factory.json` before T3 reloads the workflow file. `review-models.test.ts` runs every version's review body, and the body on `origin/main`, against the current and the journaled config. `spend.ts` reads OpenCode sessions, so it covers only review round 1. The implementer builds the ticket itself and leaves standards to review. `explore` (`.opencode/opencode.json`) only serves OpenCode sessions. Rework that changes behaviour (review findings, CI fixes) is test first and fixes the whole class of each finding (`factory/agents/rework`); rework carrying a human's words is `rework-human`; mechanical fixes, PR bodies and conflicts with `main` are `rework-light`. Haiku rework introduced new bugs in #38 and #40, each costing a review round, a rework and a CI run. The nightly metrics report spend per workflow step (`metrics.ts`); a day over `retroThresholds.dailyCostUsd` trips the retro.
- Answer questions: **Open workflows → Needs you**, or `t3 workflow questions`.
- Changing a workflow body: bump its `version` and keep the old definition until its runs finish. The review and nightly bodies take a per-version `features` object for this: register the new version with the new flags and leave the old call in place; delete the old call once `t3 workflow list` shows none of its runs open.
- `bun run check` includes `factory:check`: the factory scripts' tests and `check-workflows.ts`, which fails on two steps that can share a name in one run, or a T3 name used without being taken from `T3`. T3 itself only reports these when a run reaches them.
- Reloading by hand: T3 resolves the symlink once per process, so pointing it at a different file (another worktree) still loads the root checkout's copy. Edit or pull in the root checkout, then re-run the `ln -sfn`. T3 skips a file whose text it has already seen; if a reload is ignored, `rm` the link, wait a few seconds, and link it again.
- Swapping a model: edit the agent's frontmatter; compare before and after with the nightly scores.

## Devices

The VPS has no hardware virtualization, so no Android emulator runs here; emulator journeys run in GitHub Actions. The physical phone is reachable over Tailscale with Android wireless debugging (`adb connect <phone-tailscale-ip>:<port>`), and T3's Device panel drives it through `ANDROID_HOME` (`~/Android/Sdk`, set in `~/.t3/service.env`). Wireless debugging switches off after a phone reboot or Wi‑Fi change; agents treat "no device" as "use component-test screenshots instead".
