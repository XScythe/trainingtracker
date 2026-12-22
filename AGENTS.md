# AGENTS.md

TrainingTracker: a personal, local-first Android app (Expo, React, TypeScript, Bun) for planning, performing and analysing weight training, cardio and body weight. The software factory in `factory/` turns its tickets into PRs.

## Commands

- Use `bun` for every install and script.
- `bun run check:quick` while working: lint, typecheck and the tests your change reaches.
- `bun run check` before pushing. The pre-push hook runs it too, and skips what already passed.
- One test file: `bun test src/domain/<name>.test.ts` (the `"vitest"` imports run on Bun), or `bun run jest tests/<name>.test.tsx` for a screen.
- `rg`, not `grep`: a hook rejects `grep`. `fd`, `ast-grep`, `dust` and `hyperfine` are installed too (`docs/agents/tools.md`).

## What the code does not show

- The repo is **public**. Personal data (real workout exports, Weigh-ins, Backups) stays out of git; tests use synthetic fixtures.
- Name code, tickets and tests with the terms in `GLOSSARY.md`; each entry lists the words to avoid.
- Workout rules live in `src/domain/`, which imports nothing from React, Expo or the database.
- The skills these docs name are in `factory/skills/<name>/SKILL.md`. Read the file when your Skill tool does not list it.

## Read when it applies

- Choosing where code goes, or how to test it: `CODING_STANDARDS.md`, the rules review enforces.
- A decision that looks odd: `docs/adr/`.
- Issues, labels, blocking: `docs/agents/issue-tracker.md` (GitHub Issues on `XScythe/trainingtracker`, via `gh`) and `docs/agents/triage-labels.md`.
- Working on the factory itself: `factory/README.md`.
- End-to-end flows on a phone or in CI: `.maestro/README.md`.

## UI work

`DESIGN.md` (what a screen is for and leaves out) and `docs/design/style-guide.md` (tokens, layout, primitives) are binding for any change to a screen, a primitive or text the user reads.

Such a change also loads the `antislop` skill with `antislop-ui`, `antislop-layoutmobile` and `antislop-human` (and `antislop-copywriting` for copy), in **during** mode. This line is the mode choice, so never ask the mode question: factory agents run AFK. Skip its web-only rules (pages, Core Web Vitals, hover) and say so in the Delivery Gate. `expo-design-system` covers tokens and reusable primitives.

`docs/agents/ui-evidence.md` says what evidence the Delivery Gate takes, with and without a device. Where the skills differ from it, it wins.
