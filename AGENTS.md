# AGENTS.md

TrainingTracker: a personal, local-first Android app (Expo, React, TypeScript, Bun) for planning, performing and analysing weight training, cardio and body weight. The software factory in `factory/` turns its tickets into PRs.

## Commands

- Use `bun` for every install and script.
- `bun run check:quick` before each commit, whole: lint, typecheck, format, guards, knip and the tests your change reaches. A commit is ready when it passes.
- `bun run check` before pushing. The pre-push hook runs it too, and skips what already passed.
- `bun run push [<branch>]` instead of `git push`: it exits non-zero unless `origin` has the commit.
- One test file: `bun test src/domain/<name>.test.ts` (the `"vitest"` imports run on Bun), or `bun run jest tests/<name>.test.tsx` for a screen.
- `rg`, not `grep`: a hook rejects `grep`. `fd`, `ast-grep`, `dust` and `hyperfine` are installed too (`docs/agents/tools.md`).

## What the code does not show

- The repo is **public**. Personal data (real workout exports, Weigh-ins, Backups) stays out of git; tests use synthetic fixtures.
- Name code, tickets and tests with the terms in `GLOSSARY.md`; each entry lists the words to avoid.
- Workout rules live in `src/domain/`, which imports nothing from React, Expo or the database.
- The skills these docs name are in `factory/skills/<name>/SKILL.md`. Read that file even when your Skill tool lists the same name: a personal copy can be a different version.

## Read when it applies

- The owner corrects you, or a review finds a mistake made before: `factory/skills/correct/SKILL.md`, so that it cannot be made a third time. Its rule table is `docs/agents/owned-by-tooling.md` for what a check enforces and `CODING_STANDARDS.md` for judgement calls.
- Choosing where code goes, or how to test it: `CODING_STANDARDS.md`, the rules review enforces.
- Weighing one good solution against another: `docs/goals.md`, in order of importance.
- A decision that looks odd: `docs/adr/`.
- Issues, labels, blocking: `docs/agents/issue-tracker.md` (GitHub Issues on `XScythe/trainingtracker`, via `gh`) and `docs/agents/triage-labels.md`.
- Working on the factory itself: `factory/README.md`.
- A PR based on another PR, or a fix to one that has PRs above it: `docs/agents/stacked-prs.md`.
- End-to-end flows on a phone or in CI: `.maestro/README.md`.

## UI work

`DESIGN.md` (what a screen is for and leaves out) and `docs/design/style-guide.md` (tokens, layout, primitives) are binding for any change to a screen, a primitive or text the user reads.

Load the `antislop` skills on demand: when a change alters how a screen looks, how it is laid out or what it says. A behaviour or data fix that alters none of these needs none. Read `antislop` (the core) first, then only the ones the change touches:

- `antislop-ui`: color, components, motion
- `antislop-layoutmobile`: sizes, grids, overflow, tap targets
- `antislop-human`: contrast, states, labels, the keyboard
- `antislop-copywriting`: text the user reads

Use **during** mode. This line is the mode choice, so never ask the mode question: factory agents run AFK. Skip the web-only rules (pages, Core Web Vitals, hover) and say so in the Delivery Gate. `expo-design-system` covers tokens and reusable primitives. `modern-web-guidance` does not apply: the app is native Android.

`docs/agents/ui-evidence.md` says what evidence the Delivery Gate takes, with and without a device. Where the skills differ from it, it wins. A PR that changes a screen carries before and after pictures; that page says how.
