# Coding standards

Read by the review agent. Mechanical rules belong in lint, typecheck or tests; this file holds judgement calls.

## Domain

- Names come from `GLOSSARY.md`. A Session is a `Session`, never a `Workout`; a Set Log is a `SetLog`. An _Avoid_ word in code is a finding.
- Workout rules (Double Progression, Estimated 1RM, Best-Practice Checks, Trend Weight, Alternatives, Lyfta import parsing) live in the pure domain layer as functions over plain data. Screens and database code call them; they never re-implement them.
- Goal Profile targets, Best-Practice Check thresholds and Exercise metadata are data files with cited sources, not constants scattered through code.
- Weights are stored in kg and distances in km; conversion to lb happens only at display.

## Modules

- Prefer deep modules: a small interface hiding real behaviour. Read the `codebase-design` skill when adding a module or seam.
- The database schema has one source of truth (Drizzle schema + generated migrations). Every schema change ships with its migration and a test that migrates a populated database.
- The Backup format is versioned; any change bumps the version and keeps importing older versions.

## Tests

- Test through the module's public interface; never assert on internals.
- Domain logic is covered by Vitest tests written first (red-green-refactor, `tdd` skill).
- Screens get React Native Testing Library tests for behaviour that matters to a Session in progress (Rest Timer, logging a set, resuming).
- Fixtures are synthetic. A real person's export or data in a fixture is a blocking finding.

## Pull requests

- One ticket per PR; the PR body follows the `pr` skill and links its issue with `Closes #n`. Changes to the factory itself (retro PRs, human factory edits) have no ticket: their body explains the motivating PRs or runs instead.
- A PR that touches the schema, migrations, Backup format, dependencies, CI or `factory/` says so in its first line.
