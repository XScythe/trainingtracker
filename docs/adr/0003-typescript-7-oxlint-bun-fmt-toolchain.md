# TypeScript 7, Oxlint and `bun fmt` as the toolchain

Superseded in part by ADR 0004: `bun lint` now runs this `.oxlintrc.json` in place of Oxlint, `bun test` runs the unit tests, and `tsrs` type checks in place of `bun check`.

We type check with the native TypeScript 7 compiler through `bun check` (`bun check --no-script`, also for `factory/`), lint with Oxlint, and format with `bun fmt`, configured in `bunfig.toml`. These are native tools, so `bun run check` stays cheap enough to run before every push and keeps CI minutes and reviewer tokens down.

Oxlint runs with the type-aware backend (`oxlint-tsgolint`), correctness and suspicious categories as errors, the type-aware `typescript/*` rules, react, import, unicorn, vitest and jest rules, and the React Compiler rules from `eslint-plugin-react-hooks` loaded as a JS plugin. It lints `factory/` too. The pure-domain boundary (`src/domain/` imports no React, Expo, Drizzle or data API) is an `no-restricted-imports` override in `.oxlintrc.json`, proven by `src/domain/domain-boundary.test.ts`.

ESLint and typescript-eslint are removed: every rule we relied on has an Oxlint equivalent. `eslint-plugin-react-hooks` stays as a dependency only because Oxlint loads it as a plugin. Its `eslint` peer would make bun install ESLint, so `package.json` overrides `eslint` to the empty package in `tooling/eslint-stub`: ESLint and its CLI are not installed.

## Considered Options

- **Keep ESLint + typescript-eslint**: Rejected because it is an order of magnitude slower and needs its own TypeScript program.
- **Oxlint `--type-check` in place of `bun check`**: Not adopted; `bun check` stays the type-check authority until Oxlint reports the same errors on this repo.
- **Biome**: Rejected because its type-aware rule coverage is thinner.
