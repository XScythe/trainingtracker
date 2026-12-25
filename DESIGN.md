# Design direction

What TrainingTracker should feel like, and what every screen leaves out. `docs/design/style-guide.md` says how to build it (tokens, primitives, contrast); this file says what to build. Where the two disagree, this file is the target and the style guide is updated with the restyle that closes the gap.

Dial: ENERGY 1 / RHYTHM 1 / MOTION 1

## Feel

A gym notebook, not a dashboard. The reference is Hevy or Strong: one person, mid-workout, sweaty thumb, glancing at the phone between sets. The app answers "what do I lift next, and what did I lift last time", logs a set in one tap, and gets out of the way.

- **Small and dense.** Show more of the workout, not more decoration. Many sets fit on one screen.
- **Quiet.** Dark, flat, few containers. The palette is muted: charcoal with a slight green cast and a sage `accent`, no neon and nothing fully saturated, so the screen does not glare in a dim gym. Colour only where it means something: `accent` for the one primary action, a Personal Record, progress.
- **Obvious.** Each screen has one job, stated by its title. Nothing to learn, nothing to configure before the first Session.

## Density

Compact, with hit areas kept at 48 dp by padding the press area, never by making the visible control big.

| Element              | Visible size                                                 | Notes                                                     |
| -------------------- | ------------------------------------------------------------ | --------------------------------------------------------- |
| Body text            | 15 sp (Inter)                                                | Captions and labels 13 sp                                 |
| Screen title         | 22 sp (Barlow Condensed)                                     | In the header, never repeated in the content              |
| Numbers in a set row | 17 sp (Barlow Condensed, tabular)                            | Load, reps, previous performance                          |
| The one big number   | 40 sp                                                        | Only the Rest Timer countdown                             |
| List and set rows    | 44 dp                                                        | Press area 48 dp                                          |
| Buttons              | 40 dp                                                        | Press area 48 dp; the primary action at the bottom: 52 dp |
| Gaps                 | 8 dp between rows, 16 dp between sections, 16 dp screen edge | No card padding beyond 12 dp                              |

Big controls are kept for what is pressed mid-set with a shaky hand: the log-set check and the Rest Timer's controls (52 dp).

## The set row

The heart of the app. A Session is a list of Exercises; each Exercise is a header and a table of its sets:

```
Barbell Bench Press                         ⋮
SET   PREVIOUS      KG     REPS      ✓
1     60 × 8        60     8         ✓
2     60 × 8        [60]   [ 8]      ○
W                   40     10        ✓      ← a warm-up shows its Set Type as the set label
+ Add set
```

- One row per set. Load and reps are typed in place, prefilled from the Progression Suggestion, else from the row's PREVIOUS set; tapping ✓ logs the Set Log.
- PREVIOUS is the last Session's Hard Set at the same position among Hard Sets, in `text-muted`, shown as it was logged. A warm-up row has none, so adding a warm-up never shifts the comparison. Tapping it copies it into the row.
- Once a set is logged, its PREVIOUS cell says under last time's set how this one compares: the load where it changed (`+2.5 kg`), the reps where they did (`+1 rep`), both where both did (`+2.5 · −3`), else `same`. More is in `accent`, anything else in `text-muted`: a set that fell short is information, not an error. A set that is a Personal Record says so below its row as soon as it is logged.
- History is reused only within one kind: the PREVIOUS set fills a row, as a prefill or by a tap, only when its Load Type and measure match the Exercise's now. Otherwise the row gets nothing from it and PREVIOUS is plain text. The Progression Suggestion, Estimated 1RM and Personal Records never mix in Set Logs of another Load Type or measure either.
- Set Type defaults to Working and RIR to none. Both, and notes, live behind a tap on the set label (a bottom sheet), never as chips on the row.
- A logged row dims its inputs and fills its ✓; the next unlogged row is where focus goes, and it alone sits on `surface`, so that it is found at a glance.
- After ✓ the Rest Timer follows the domain rule (`restAfterSet`), and shows as a slim bar above the bottom action, not a panel. A rest is the Set Prescription's duration, or the default for an Exercise without one. A set of any Superset Exercise but the last leaves the Rest Timer as it was; where a rest is due and its duration is zero, none starts and the bar goes away.
- The rest adapts to the set just logged (`src/domain/adaptive-rest.ts`): longer after a set to failure, below its rep range or with clearly fewer reps than last time or than the set before, shorter after a warm-up. Noting how hard a set was, or correcting its reps, while its rest runs changes that rest. The bar says why in one line, and one switch in Settings turns it off. Once the rest is over the bar counts the time since, until the next set.
- The button at the bottom logs the next set too, saying what it logs, so that a set takes one press of the thumb wherever its row is. It is Finish Session once every planned set is logged, which for an Exercise without a Set Prescription is as many as last time; until then Finish Session is below the Exercises and asks first, as a Session cannot be opened again once it is finished.
- What is typed is kept while the app runs: leaving the Session and coming back finds it.
- The live Session has one notification, also on the lock screen: the rest counting down with −15, +15 and skip, and the next set, which can be logged there. It vibrates shortly 10 seconds before the rest ends and longer at the end; Settings switches the vibration and the sound.
- A strip above the tables says where the Session stands: its time, sets done of those planned, and volume against last time's same sets.

## Secondary actions

The screen shows what is touched every time; everything else is one tap away.

- **Defaults first.** Pick the value most people want (Working set, no RIR, the Gym Profile's plates) and show it as text, not as a choice.
- **⋮ menu or long press** for actions on a thing: rename, duplicate, reorder, start, delete. Never a row of buttons under every item.
- **Bottom sheets** for a choice with more than three options (Set Type, RIR, Equipment, swapping an Exercise). Chips only for a filter the user flips often, at most one row of them.
- **Reorder by dragging** a handle, not with Move up / Move down buttons.
- **Destructive actions** are the last menu item, in `danger`, with an undo snackbar instead of a confirmation dialog where the data can be restored.

## Navigation

Bottom tabs, three of them, each a stack:

| Tab      | What it is for                                                    | Opens on                                                                                                                                                                                                                                                                                                                                    |
| -------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Train    | Doing the workout and seeing what you did, as one timeline        | Next Up: the next Workout Template of the active Program and one Start button. Below it, past Sessions newest first, each opening its Session Report. A live Session takes over this tab until it is finished. The header holds Programs (the Program Builder and the Exercise library) and a gear for Settings.                            |
| Body     | Body weight on its own                                            | Record a Weigh-in (one tap), the Trend Weight chart and the weekly change.                                                                                                                                                                                                                                                                  |
| Insights | Whether training and body weight are on track, and what to change | This week's Insights from the Best-Practice Check against the Goal Profile, then charts: Estimated 1RM and Personal Records per Exercise, Hard Sets per muscle per week, Trend Weight against the Goal Profile's target weekly change. Each recommendation, for training or diet, is an Insight that states its reason and the cited range. |

- Settings (units, Gym Profiles, Goal Profile, Import, Backup, Report a bug) is set once and opened rarely: it sits behind the gear on Train, two taps deep, never as a tab.
- Diet recommendations come from Trend Weight against the Goal Profile ("losing 0.3 %/week, Fat Loss target 0.5–1 %"). The app logs no food, so it gives no calorie or macro advice.
- Every header shows a human title ("Push A", "Bench Press"), never a route.
- No hub screen of cards pointing at other screens: the tabs are the hub.
- The ⋮ in the header holds only actions about the whole screen.

## Empty and first-run states

One line saying what is missing and one button to fix it, inside the list where the content would be. No illustration-sized icons, no card around an empty state. First run asks only what the first Session needs (units, then a Starter Program or a freestyle Session); the rest waits until a screen needs it.

## Text

Short, concrete, in the glossary's words. Labels are nouns ("Load", "Reps"), buttons are verbs ("Start", "Log set", "Finish"). No exclamation marks, no encouragement copy, no explanations of what a control obviously does. Numbers carry their unit once per column header, not in every cell.

## Leave out

- Cards around single items, cards inside cards, a card around a whole screen.
- More than one `accent` element on a screen.
- Rows of pill buttons; pills as actions.
- Chips for a choice the user makes on fewer than one set in ten.
- Duplicate information: the Exercise name in both the header and a caption, the screen title in the content.
- Decorative icons beside text that already says it.
- Explanatory paragraphs on a screen; put rare explanations behind an info icon.
