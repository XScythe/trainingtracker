# `bun lint` and `bun test` in place of Oxlint and Vitest

Since Bun 1.5 we lint with `bun lint --type-aware` and run the Domain and Data unit tests with `bun test`. This replaces Oxlint, `oxlint-tsgolint` and Vitest's run in `bun run check`. ADR 0003 still holds for `bun check` (which Bun 1.5 moves to TypeScript 7.1) and `bun fmt`. Its Oxlint paragraphs now describe `bun lint`.

`bun lint` reads `.oxlintrc.json` unchanged: the same plugins, categories, rules, the `src/domain/` `no-restricted-imports` override, and `eslint-plugin-react-hooks` as a JS plugin. On this repo it reports what Oxlint reported in about half the time. The config stays in `.oxlintrc.json`, not `bunfig.toml` `[lint]`, because Bun documents no per-file overrides there and `bun lint --init` itself says the file is enough.

The unit tests keep their `"vitest"` imports. `bun test` runs them natively, and `tsconfig.test.json` types them with `bun-types/vitest`. `bunfig.toml` `[test]` sets `root = "src"`, so a bare `bun test` never picks up the Jest screen tests; the factory tests run by path (`./factory/scripts`).

## Consequences

- Coverage gates: `bun test` has one global threshold and reports lines and functions but not branches. `scripts/coverage-gates.ts` gates each folder from the lcov report. A gated file that no test loads counts as wholly uncovered, the way Vitest's `coverage.include` counted it. The 90% and 80% **branch** gates become **function** gates.
- Vitest stays installed for Stryker only (`vitest.config.mts`). Stryker has no `bun test` runner. Its command runner would rerun the whole domain suite (about 11 s) for each mutant, so the weekly mutation job would outgrow its 180-minute limit.
- The `typescript` package stays on 6.x. Six scripts and tests (`scripts/raw-palette.ts`, `scripts/ui-primitives.ts`, `scripts/glossary-words.ts`, `factory/scripts/merge-main.ts`, `factory/scripts/test-internals.ts`, `src/theme/screen-contrast.test.ts`) walk the AST with `ts.createSourceFile`. TypeScript 7.1's package ships no in-process parser: its `typescript` entry exports only the version, and parsing goes through the `typescript/sync` API to the native compiler. Type checking already runs on 7.1 through `bun check`.

- The unit tests run on two `--parallel` workers. That takes about 19 s with coverage, down from 31 s. Two matches Jest's `maxWorkers`, because parallel agents share this host. Their lcov report is identical, file for file, to a serial run.
- The pre-commit lint is `bun lint --staged --fix`. It finds the staged files and stages its fixes again, so lefthook no longer passes `{staged_files}` or sets `stage_fixed`.
- `factory/scripts/pr-edits.ts` pairs lines with `Bun.diff.hunks` (no context) in place of `git diff --no-index` over two temporary files. Bun's diff takes the same number of edits as Git's pinned Myers diff, but it does not always align them the same way: in a fuzz of 400 random edits, 18 came out as different hunks. `carries()` still rebuilds the new head line for line, so a different alignment can only make a PR's edits be rated again, never be called the same when they are not.

## Considered Options

- **`bun check -i`**: Not adopted. A full `bun check` of the three projects takes about 0.75 s here, so the incremental check saves about 0.6 s and adds `*.tsbuildinfo` files, which Bun trusts without checking.
- **`bun lint --changed` for the quick check**: Not adopted. `scripts/check.ts` already needs the changed paths to decide which checks run, and passes the lintable ones to `bun run lint`.
- **`bun:sqlite` in place of `better-sqlite3`**: Not possible while the Jest screen tests open the test database (`src/data/testing.ts`) under Node.

- **Jest screen tests on `bun test`**: Not possible yet. React Native ships Flow source (`import typeof`) that only the Babel transform in `jest-expo` reads.
- **Lint config in `bunfig.toml` `[lint]`**: Deferred until Bun documents per-file overrides there.
- **`bun-types` `bun:test` imports**: Rejected. `bun:test`'s `toEqual(expected: T)` is strictly typed, so 400 assertions on branded units (`Kg`) would need casts; `"vitest"` imports keep Vitest's typing.
