# Coding standards

Read by the review agent. Mechanical rules belong in lint, typecheck or tests; this file holds judgement calls. What a check already enforces is never a review finding ([Owned by tooling](#owned-by-tooling)).

## Domain

- Names come from `GLOSSARY.md`. A Session is a `Session`, never a `Workout`; a Set Log is a `SetLog`. An _Avoid_ word in code is a finding; the `guards` check rejects the distinctive ones in declared names, and review judges the ordinary ones it leaves out (`max`, `log`, `target`…) and words in strings and comments.
- Workout rules (Double Progression, Estimated 1RM, Best-Practice Checks, Trend Weight, Alternatives, Lyfta import parsing) live in the pure domain layer as functions over plain data. Screens and database code call them; they never re-implement them.
- Goal Profile targets, Best-Practice Check thresholds and Exercise metadata are data files with cited sources, not constants scattered through code.
- Weights are stored in kg and distances in km; conversion to lb happens only at display. The compiler holds this: a stored load or distance is a `Kg` or a `Km` (`src/domain/units.ts`). No `as Kg` or `as Km` outside the units module and the database read layer (`src/data/`, where `schema.ts` brands each column once with `.$type<Kg>()`). `kg(n)` and `km(n)` are for numbers that already count that unit, such as constants, data files and arithmetic on stored values; a typed or displayed value goes through `displayToKg`, `displayToKm` or `enteredLoadKg`. A number whose unit follows a measure (a Set Log's `amount`, a Set Prescription's `min` and `max`, a comparison's totals) is typed with its measure, as `Measured` in `src/domain/set-prescription.ts`, so it is `Km` where the measure is km; `measured()` pairs the two for numbers that already count the measure, as `km()` does.
- Code that reads Set Log history (previous performance, Double Progression, Trends, Estimated 1RM) says what happens to entries logged before the Exercise's Load Type or measure changed: shown as logged, but never mixed into a suggestion or a series of the new kind. A change that reads history without deciding this is a finding.

## Modules

- Prefer deep modules: a small interface hiding real behaviour. Read the `codebase-design` skill when adding a module or seam.
- What the live Session reads as and everything done to it goes through `liveSessionOf` or `useLiveSession` (`src/components/session/liveSessionModule.ts`), for the player, the plan and the notification alike. A screen that writes to a live Session through the data module, or works out for itself what comes next, is a finding.
- The database schema has one source of truth (Drizzle schema + generated migrations). Every schema change ships with a test that migrates a populated database.
- The Backup format is versioned; any change bumps the version and keeps importing older versions.

## Style

- `docs/design/style-guide.md` is binding: a UI change that departs from its tokens, type scale, layout rules or primitives is a finding.
- Screens compose the primitives in `src/components/ui/`. A hand-styled copy of a primitive is a finding; a screen that needs something new changes the primitive and the guide. The `guards` check rejects importing react-native's `Pressable`, `TextInput`, `Button` or a `Touchable*` outside `src/components/ui/`; review judges copies built any other way.
- Dark only: no light theme, no `dark:` variants, no color written out in a `style` or color prop (import `colors` from `src/theme`).
- `accent` marks the one primary action per screen, Personal Records and progress, nothing else.
- Text sits only on the backgrounds the guide's pair table allows; a new pair is added to that table, which the contrast test reads.
- No decorative animation. Haptics come from the primary `Button`, not from screens.
- A screen not yet restyled stays in `src/theme/raw-palette-allowlist.json` and `src/theme/ui-primitives-allowlist.json` only until its restyle. Adding a file to either, or a class to the temporary block in `global.css`, is a finding.

## Tests

- Test through the module's public interface; never assert on internals. The `guards` check fails a test that reads the database back, reads `.props.children`, walks the rendered tree (`.parent`, `.children`, a native host type) or asserts what a fake workflow runner recorded about its steps (the `guards` row in `docs/agents/owned-by-tooling.md` says exactly what it follows); review judges the rest (private functions, mock call order, hidden state).
- A colour, type role or alignment the style guide asks for has no other observable in Jest, so a `props.className` assertion on it is not a finding. A class or prop asserted as a stand-in for behaviour or structure is.
- The file and wrapper lists in `tests/bug-report.test.tsx` ("knows every file that draws over the navigator") are a deliberate tripwire that makes a new sheet or gate add its reach-and-report case (ruled on #139): adding to them is not a finding.
- Domain logic is tested with unit tests written first (red-green-refactor, `tdd` skill).
- Screens get React Native Testing Library tests for behaviour that matters to a Session in progress (Rest Timer, logging a set, resuming).
- Fixtures are synthetic in content, not only in name. A real person's data in a fixture is a blocking finding.

## Pull requests

- In a stack, each change sits in the PR that owns the behaviour, with its tests and `.maestro` lines (`docs/agents/stacked-prs.md`). A PR that repairs or rewrites one below it is a finding.
- One ticket per PR; the PR body follows the `pr` skill and links its issue with `Closes #n`. Changes to the factory itself (retro PRs, human factory edits) have no ticket: their body explains the motivating PRs or runs instead. A chore nobody filed a ticket for says `No ticket: <reason>`. `factory/scripts/pr-body-check.ts` enforces the link before review, so a missing one is never a review finding.
- A PR that touches the schema, migrations, Backup format, dependencies, CI or `factory/` says so in its first line.

## Owned by tooling

`bun run check` runs these before every push, and CI runs them again: `lint`, `typecheck`, `knip`, `format`, `unit`, `jest`, `factory`, `migrations`, `expo-deps`, `bundle` and `guards`. A violation fails the push, so it is never a review finding.

`docs/agents/owned-by-tooling.md` has one row per check: its **Owns** cell says exactly what the check decides, its **Does not own** cell what sits next to it and is still for review to judge. Look up the row when you are unsure whether a check covers something; there is no need to read the table otherwise.
