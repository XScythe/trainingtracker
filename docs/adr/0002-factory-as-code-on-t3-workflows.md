# Software factory as code, run by T3 Workflows on this VM

We follow Ben Holmes's (Warp) "factory as code" layout: a `factory/` folder in the repo holds the agents (Foreman, triage, implementation, code review, risk, retro), automations, skills, scorers and model choices. Each agent follows Matt Pocock's skills (grill → spec → tickets → TDD build → two-axis review → PR → retro). The Foreman runs as T3 Workflows on the always-on VM, not on Warp Factories or in cloud CI agents. This keeps model spend on the existing Copilot subscription plus free models, and requires no paid platform. The layout stays close enough to Warp's that we could move later.

## Consequences

- Agent runs only make progress while the VM is up. Workflow files must be symlinked from `factory/` into `~/.t3/workflows/`.
- The repo is **public** so that GitHub Actions minutes cost nothing. Actions only runs deterministic checks, Maestro emulator tests and APK builds; no agents run in CI. Workout data never enters the repo.
- Low-risk PRs merge automatically only when all of these hold: every check is green, the review agent approves, the risk agent says "low", the PR is under ~400 changed lines, and it touches none of: schema/migrations, `factory/`, CI config, dependencies or the backup format. Every other PR waits for a human merge.
- The nightly retro is gated: first a deterministic metrics script, then a free model; a paid model writes a retro PR only when both say it's needed.

## Considered Options

- **Warp Factories**: early access and paid.
- **Agents running in GitHub Actions**: would need a model API key in CI, and the minutes would cost money on a private repo.
- **`opencode run` + systemd timers**: works, but has no durable multi-stage runs or approval inbox.
