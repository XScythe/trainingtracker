# Evidence for UI work

The `antislop` and `expo-design-system` skills ask for a live run, a console check, a click-through, screenshots and a Delivery Gate report. This page says what counts here, and it wins where they differ.

## Which path

A phone is connected (`adb devices`, or T3's Device panel): do the skills' checks on it (`.maestro/README.md` installs a build).

No phone is connected, the usual case on the factory host, which runs no emulator: use the table below. A missing device is neither a FAIL nor a reason to stop or ask.

| The skills ask for                   | Enough to hand over for review                                                                                                                                                     | Checked after review, by Maestro in CI                                                                                                                                                                                                                                            |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run or build                         | `bun run check` is green; CI's `bundle` check builds the Android JS bundle                                                                                                         | The APK is installed and the flows run on an emulator                                                                                                                                                                                                                             |
| Console check                        | The changed screens' component tests (`bun run jest <file>`) print no `console.error` or `console.warn`                                                                            | Nothing: the flows do not read the console. A crash fails them                                                                                                                                                                                                                    |
| Click-through                        | A component test presses each interactive element of each changed screen and asserts what happens. A bounded edit covers the elements it touches                                   | A flow does each changed screen's primary task                                                                                                                                                                                                                                    |
| Screenshot, then recheck after a fix | Not possible: component tests render no pixels. Read the styles against `DESIGN.md` and the style guide, and list the flow and `takeScreenshot` that will show each changed screen | Every changed screen is in a `takeScreenshot` (kept 3 days). No check judges the picture: once the run is done, `bun run shots <pr> <name>...` puts them on one page. Whoever hands the PR over looks at each changed screen there first, for text cut off, covered or said twice |

A change to a screen no flow reaches adds or extends a flow in the same PR. What a component test cannot drive (a drag, the keyboard covering a field, the system back button) goes into a flow.

## The report

The Delivery Gate report goes in the PR body under Evidence, in a `<details>` block when long.

- The run and click-through item (R-35) reads `PASS (no device)` once the middle column is done, with the click-through listed element by element, each with its test.
- An item that can only be judged on a rendered screen (overflow, alignment, hierarchy, the keyboard) reads `pending Maestro: <flow>`. It is not a FAIL and does not stop the handover.
- Every other item passes or fails as the skills say.

## Interaction checklist

`expo-native-ui` is not vendored, on purpose: do not fetch or install it. This list replaces its Behavior section. Styling questions the skills send there are answered by `DESIGN.md` and `docs/design/style-guide.md`. For each changed screen:

1. The primary task completes from start to finish.
2. Each empty, loading and error state the screen can reach says what is missing and offers the way out.
3. Android back closes an open sheet or menu first, then leaves the screen; nothing typed or logged is lost.
4. Leaving and returning, and for a live Session restarting the app, keeps what was entered.
5. With the keyboard open, the focused field and the primary action stay reachable.
6. Every control has an accessible name and a 48 dp press area.
7. A destructive action can be undone or asks first.
8. Long Exercise names and large numbers fit at 320 dp width, the CI emulator's.
