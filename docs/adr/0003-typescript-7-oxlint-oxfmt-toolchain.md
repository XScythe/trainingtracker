# TypeScript 7, Oxlint and Oxfmt as the toolchain

We use the native TypeScript 7 compiler (`tsc`) for type checking, Oxlint for linting; Oxfmt is the chosen formatter once formatting is adopted (not wired up yet). These are native tools, so `bun run check` stays cheap enough to run before every push and keeps CI minutes and reviewer tokens down.

Oxlint runs with the type-aware backend (`oxlint-tsgolint`), correctness and suspicious categories as errors, the type-aware `typescript/*` rules, react, import, unicorn, vitest and jest rules, and the React Compiler rules from `eslint-plugin-react-hooks` loaded as a JS plugin. It lints `factory/` too. The pure-domain boundary (`src/domain/` imports no React, Expo, Drizzle or data API) is an `no-restricted-imports` override in `.oxlintrc.json`, proven by `src/domain/domain-boundary.test.ts`.

ESLint and typescript-eslint are removed: every rule we relied on has an Oxlint equivalent. `eslint-plugin-react-hooks` stays as a dependency only because Oxlint loads it as a plugin; ESLint itself is not installed.

## Considered Options

- **Keep ESLint + typescript-eslint**: Rejected because it is an order of magnitude slower and needs its own TypeScript program.
- **Oxlint `--type-check` in place of `tsc`**: Not adopted; `tsc` stays the type-check authority until Oxlint reports the same errors on this repo.
- **Biome**: Rejected because its type-aware rule coverage is thinner.
