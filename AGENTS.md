# AGENTS.md

TrainingTracker: a personal, local-first Android app (Expo + React + TypeScript on Bun) for planning, performing and analysing weight training, cardio and body weight. Built by a software factory that lives in this repo.

## Read first

- `GLOSSARY.md`: the domain language. Name code, tickets and tests with its terms.
- `DESIGN.md`: what the app should feel like, how dense it is and what every screen leaves out. Binding for any UI change.
- `docs/design/style-guide.md`: the tokens, type, layout rules and UI primitives every screen is built from. Binding for any UI change.
- `docs/adr/`: decisions that look surprising without their reasons.
- `factory/README.md`: how tickets become merged PRs here, and which agent you are.
- `CODING_STANDARDS.md`: the rules review enforces.

## Guardrails

- The repo is **public**. Personal data (real workout exports, Weigh-ins, Backups) stays out of git; tests use synthetic fixtures.
- Workout logic lives in the pure domain layer and imports nothing from React, Expo or the database.
- Use `bun` for every install and script.

## Navigation

- Pure domain layer: `src/domain/`; app data API (database, persistence): `src/data/`; screens: `app/` and `src/components/`; UI primitives: `src/components/ui/`; design tokens: `src/theme/`.
- Shell tools: `rg` (never `grep`; enforced), `fd`, `ast-grep`, `dust`, `hyperfine`: see `docs/agents/tools.md`.

## Checks

- `bun run check:quick`: the inner loop while working (lint, typecheck and tests scoped to files changed against `origin/main`).
- `bun run check`: the full parallel suite; run it before pushing. Hooks (lefthook, installed by `bun install`) lint staged files on commit and run it on push.
- `bun run push [<branch>]`: pushes the checked-out commit and exits non-zero unless `origin` has it. Use it instead of `git push`, whose failure is easy to lose behind the check's output.

## UI work

Any change to a screen, a primitive or text the user reads loads the `antislop` skill with `antislop-ui`, `antislop-layoutmobile` and `antislop-human` (and `antislop-copywriting` for copy), in **during** mode. This line is the mode choice, so never ask the mode question: factory agents run AFK. Direction comes from `DESIGN.md`, the build rules from `docs/design/style-guide.md`; `expo-design-system` covers tokens and reusable primitives. Where antislop's web-only rules (pages, Core Web Vitals, hover) do not apply to a native Android screen, say so in the Delivery Gate and skip them.

`docs/agents/ui-evidence.md` says what evidence the Delivery Gate takes, with and without a device, and replaces the `expo-native-ui` checklist. Where the skills differ from it, it wins.

## Agent skills

### Issue tracker

GitHub Issues on `XScythe/trainingtracker` via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the root. See `docs/agents/domain.md`.

## End-to-end

Maestro flows live in `.maestro/`; see `.maestro/README.md` to run them on a phone over adb.
