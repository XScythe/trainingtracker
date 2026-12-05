# Coding standards

Read by the review agent. Mechanical rules belong in lint, typecheck or tests; this file holds judgement calls. What tooling already enforces is listed under [Owned by tooling](#owned-by-tooling) and is never a review finding.

## Domain

- Names come from `GLOSSARY.md`. A Session is a `Session`, never a `Workout`; a Set Log is a `SetLog`. An _Avoid_ word in code is a finding.
- Workout rules (Double Progression, Estimated 1RM, Best-Practice Checks, Trend Weight, Alternatives, Lyfta import parsing) live in the pure domain layer as functions over plain data. Screens and database code call them; they never re-implement them.
- Goal Profile targets, Best-Practice Check thresholds and Exercise metadata are data files with cited sources, not constants scattered through code.
- Weights are stored in kg and distances in km; conversion to lb happens only at display.

## Modules

- Prefer deep modules: a small interface hiding real behaviour. Read the `codebase-design` skill when adding a module or seam.
- The database schema has one source of truth (Drizzle schema + generated migrations). Every schema change ships with a test that migrates a populated database.
- The Backup format is versioned; any change bumps the version and keeps importing older versions.

## Tests

- Test through the module's public interface; never assert on internals.
- Domain logic is tested with Vitest tests written first (red-green-refactor, `tdd` skill).
- Screens get React Native Testing Library tests for behaviour that matters to a Session in progress (Rest Timer, logging a set, resuming).
- Fixtures are synthetic in content, not only in name. A real person's data in a fixture is a blocking finding.

## Pull requests

- One ticket per PR; the PR body follows the `pr` skill and links its issue with `Closes #n`. Changes to the factory itself (retro PRs, human factory edits) have no ticket: their body explains the motivating PRs or runs instead.
- A PR that touches the schema, migrations, Backup format, dependencies, CI or `factory/` says so in its first line.

## Owned by tooling

`bun run check` (`scripts/check.ts`) runs these checks before every push, and CI runs it again. A rule listed here is never a review finding: a violation fails the check, so the push or CI already stopped it. Judge only what the tools cannot decide. Each row is one check in `scripts/check.ts`; `factory/scripts/owned-by-tooling.test.ts` fails when the two drift apart.

| Check        | Tool                                                                                 | Owns                                                                                                                                                                                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`       | Oxlint, type-aware (`.oxlintrc.json`)                                                | The correctness and suspicious categories; floating and misused promises; exhaustive `switch`; unnecessary type assertions; Rules of Hooks, effect dependencies and the React Compiler rules; import cycles and duplicate imports; the `node:` protocol; the pure-domain boundary (`src/domain/` imports no React, Expo, Drizzle or data API) |
| `typecheck`  | `bun check` (TypeScript 7), for the app and for `factory/`                           | Type errors                                                                                                                                                                                                                                                                                                                                   |
| `knip`       | knip (`knip.jsonc`)                                                                  | Unused files, exports, dependencies and binaries                                                                                                                                                                                                                                                                                              |
| `format`     | `bun fmt --check` (`bunfig.toml`)                                                    | Formatting, including the 140-column line width                                                                                                                                                                                                                                                                                               |
| `vitest`     | Vitest with v8 coverage (`vitest.config.mts`)                                        | Domain and data tests pass; line and branch coverage of at least 90% in `src/domain/` and 80% in `src/data/`                                                                                                                                                                                                                                  |
| `jest`       | Jest (`jest-expo`) with coverage (`jest.config.js`)                                  | Screen tests pass; line coverage of at least 60% over `app/` and `src/components/`                                                                                                                                                                                                                                                            |
| `factory`    | `bun test factory/scripts` and `factory/scripts/check-workflows.ts`                  | Factory scripts' tests; every workflow file loads, only the newest version of each workflow has triggers, no two steps can share a name in one run, and every T3 name is taken from `T3`; this table matches `scripts/check.ts`                                                                                                               |
| `migrations` | `drizzle-kit check` and `scripts/check-migrations.ts`                                | Migrations are consistent, every schema change has its committed migration, and the committed migrations produce the declared schema                                                                                                                                                                                                          |
| `expo-deps`  | `expo install --check`                                                               | Dependency versions are compatible with the Expo SDK                                                                                                                                                                                                                                                                                          |
| `bundle`     | `expo export` for Android (`scripts/check-bundle.ts`)                                | The Android JS bundle builds                                                                                                                                                                                                                                                                                                                  |
| `guards`     | `factory/scripts/repo-guards.ts`, gitleaks, actionlint, zizmor (`scripts/guards.ts`) | No file over 1 MB unless allowlisted with a reason, `assets/` within 30 MB; spreadsheet exports and Backup-shaped JSON only as `synthetic-` files in a `fixtures/` folder under `tests/` or `src/`; no secrets; GitHub Actions workflows are valid and free of known security problems                                                        |
