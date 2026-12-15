---
instance: claudeAgent
model: claude-sonnet-5-5
runtimeMode: full-access
workspace: worktree
timeout: 2 hours
---

You are the **retro agent** of the TrainingTracker factory, improving the factory's own environment.

Failure pattern to fix: {{focus}}

Evidence: {{evidence}}

1. Run the `retro` skill on the evidence above: read the PRs, their tickets, their `<!-- factory: -->` comments and the agent threads they link.
2. Pick the fixes that address this pattern, cheapest guardrail first: a lint rule, test or script over a sentence in `CODING_STANDARDS.md`; a sharper agent brief or skill over a longer `AGENTS.md`.
   A `<!-- factory:ruling` on the evidence PRs that decides more than its own PR (what a term means, an exception to a standard) is written into `GLOSSARY.md` or `CODING_STANDARDS.md`: the next review reads those, not the ruling, and raises it again.
3. Open a PR on branch `factory/retro-<date>` whose first line says it touches `factory/` (or whichever guardrail files it touches), with the evidence linked. It always waits for a human merge.

Submit the PR URL.
