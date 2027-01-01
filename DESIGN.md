# Design direction

What TrainingTracker should feel like, and what every screen leaves out. `docs/design/style-guide.md` says how to build it (tokens, primitives, contrast); this file says what to build. Where the two disagree, this file is the target and the style guide is updated with the restyle that closes the gap.

Dial: ENERGY 2 / RHYTHM 2 / MOTION 2

## Feel

A music player for a workout. The plan is mostly known before the Session starts, as a playlist is, so the screen is given to the one thing happening now: the set to do, or the rest running. The rest of the plan is a queue one swipe away. The user is mid-workout, with a sweaty thumb and the phone at arm's length or on the floor. The app answers "what do I lift next, and what did I lift last time", logs a set in one press, and says how long to rest.

- **One thing, large.** Each screen has one job and gives it the room: the number that matters is the biggest thing on it, the action is a wide button under the thumb. What is needed less often is one tap or swipe away, not smaller print on the same screen.
- **Glass.** What floats over a screen, its title, the tabs and the mini player, is dark frosted glass, small and out of the way: it leaves as the screen is read on and comes back as soon as it is scrolled back.
- **Calm.** Dark charcoal with a slight green cast and a sage `accent`: no neon and nothing fully saturated, so the screen does not glare in a dim gym. Shapes are filled, not outlined. Colour only where it means something.
- **Real.** Exercises are recognised by their photo, muted to the app's colours, wherever one is chosen or done. Nothing is illustrated that is not in the data.
- **Obvious.** Nothing to learn, nothing to configure before the first Session.

## Size

The thumb zone is the bottom half of the screen: what is pressed goes there, what is only read goes above it.

| Element                | Size                                                     | Notes                                                             |
| ---------------------- | -------------------------------------------------------- | ----------------------------------------------------------------- |
| The number of a screen | 64 sp                                                    | One a screen: the Trend Weight, a rest's countdown (larger still) |
| Screen title           | 19 sp in the header                                      | 26 sp over the date at the root of a tab; never repeated below    |
| Body text              | 16 sp                                                    | Captions and labels 13 sp                                         |
| The primary action     | 52 dp, full width                                        | Pinned at the bottom; Done and Start of the live Session 64 dp    |
| Other buttons, fields  | 48 dp                                                    | Filled, with a 16 dp corner                                       |
| List rows              | 48 dp and up                                             | With an icon or a photo in a 44 dp tile where one helps find it   |
| Set table rows         | 48 dp, their ✓ the same                                  | Rows touch; what shows is drawn 6 dp inside                       |
| Gaps                   | 8 dp in a group, 16 dp between groups, 16 dp screen edge | Cards are padded 20 dp                                            |

Nothing pressable is under 48 dp.

## The live Session

A player. It fills the screen, without tabs or a header, and is in one of two states that can be told apart from across the room: a set under way is green, a rest is blue. Each gives way to the other by itself.

```
     The set (green)              The rest (blue)              The whole plan
┌───────────────────────┐   ┌───────────────────────┐   ┌───────────────────────┐
│ ⌄ ◷  Push A  12m   ≡ ⋮│   │ ⌄    Push A  12m   ≡ ⋮│   │ Push A              ✕ │
│  (photo of the        │   │        1m 48s         │   │ 12m       4 of 12 sets│
│   Exercise)   ▷ How to│   │  Longer rest: …       │   │ ▣ Bench Press       ⋮ │
│ Bench Press           │   │░░░░░░░░░░░░░░░░░░░░░░░│   │   ● 2/3  ◎ 6–15  ◷ 2m │
│ ( ✓ )(Set 2 · 12s)(3)⚙│   │ ✓ Set 2 · 60 kg  ↑ 1 ↶│   │   1  60 × 8  60  8  ✓ │
│                       │   │ Reps done     −  8  + │   │   +                   │
│     ↺ 60 × 8  +1 rep  │   │ [ 0 | 1 | 2 | 3 | 4+ ]│   │ ▣ Row             ▶ ⋮ │
│ [  kg   ]  [  reps  ] │   │ ▣ (Next set)          │   │   0/3 ───             │
│ [ 62.5  ]  [   8    ] │   │   60 kg × 8 reps    ✎ │   │ [+ ] [cardio] [finish]│
│ [ − | + ]  [ − | +  ] │   │   Set 3 of 3 · Bench  │   │ ▣ Curl  Skipped     ↶ │
│ ⏮   [      ✓     ]  ⏭ │   │ ‖   [     ▶      ]  ⏭ │   │ [  Log 60 kg × 8    ] │
└───────────────────────┘   └───────────────────────┘   └───────────────────────┘
```

- **The set.** The Exercise's photo takes the height that is left and runs into the green ground; its name, its sets and the numbers stand together above the button. With no planned set left, Finish stands above the button too, and asks first, as another set could follow. Its sets stand in a row: ✓ for those done, their number for those to come, and the one being done as a bright pill that names it, with a clock from the end of the rest or from Start; where they do not all fit it stands alone, "Set 3 of 3", as a mark too narrow for its ✓ says nothing; the first set, with nothing before it, has no clock. Load and reps stand in two tiles, stepped or typed, and a stepper moves the load to the next one the Gym Profile can make. A tile has its unit above the number and − and + under it, each half the tile wide. Above them stands last time's set, behind the sign of what has been, and how this one compares; a tap takes last time's numbers. What is wrong with a typed number is said in that place. On the last of its sets a small ＋ beside them adds one more. ◷ in the corner goes back to the rest, for a set begun too soon: to what was left of it, or for as long again.
- **A set probably done** and not logged is asked about, quietly: once its clock passes the longer of 90 s and twice what the set should take (`src/domain/session-length.ts`), the clock turns to `warning`, the mini player's too, and "Done with this set?" stands over ✓, in room kept for it, so that nothing moves. A screen reader hears it once. No vibration, sound or popup: it goes as the set is logged or the rest is gone back to, and another Exercise turned to is counted from that moment. Once asked, it stays through numbers typed or stepped, and in sight while one is typed; a swiped-away notification is not brought back to ask it. The first set, which has no clock, is never asked about.
- **Warm-ups** are led one by one, never logged at once. Until an Exercise's first Hard Set a flame beside its sets opens the ramp to its load; "Add warm-ups" puts it before the first set, and each is then a set like any other, "Warm-up 2 of 4", with its own shorter rest. The same flame, filled, skips what is left, and the first Hard Set does so by itself.
- **Done** is the one large button, a ✓ without a word, as the set reads above it. It logs the set as it reads and starts the rest, because nobody types with a bar in their hands. What was different is put right in the rest.
- **The rest.** The countdown is read from the floor, over a fill that drains with it. Under it is one card about the set just done: which it was, its load, how it went against last time, with a trophy where it set a Personal Record, and Undo in the first line, then how many reps it really was and how many were left to spare; the rest adapts to each answer. Under that is what Start begins, and Start itself, on one card, so that the button never has to be matched to what stands above it: a bright pill says "Next set", "Next Exercise", "Next in Superset" or "Extra set", as the set under way has one, then its photo and what matters of it large, and the button names the set it starts ("▶ Set 3"). A press on its ✎ side opens it to be put right while the rest runs on in a chip at the top.
- **The end of a rest is an event.** The blue runs out, green comes up from the bottom and the numbers grow into place, in half a second. Start does the same early, and Done the reverse. A system set to leave out animations gets the change at once.
- **Pause** holds the countdown and nothing else: it stands still, the fill dims, and it says Paused, here, in the plan's bar and in the mini player.
- **The Session goes on by itself.** After the last planned set of an Exercise the next Exercise is what Start begins, with its photo, its name and its first set. Of an Exercise nobody planned the sets of, as many as last time are expected, and three the first time. Other ways to go on are a few small words over the card, without a ground: Extra set, which only puts that set in the card and leaves the rest running; from there Next Exercise, or a new one where none is left; and Finish with nothing planned left. An added set given up for the next Exercise is not told as skipped. The rest after a Superset's round asks for the reps of every set in it. An Exercise added to a freestyle Session is the one to do next.
- **The controls are a music player's**: ⏮ goes to the Exercise before. ⏭, small beside the large button, is for who has had enough of an Exercise: it leaves out the planned sets left and goes on. The sets done are kept, the app does not come back to it, Undo stands under the corner buttons for a moment, and the plan can bring it back later. With no planned set left it only goes on, and after the last Exercise it is a dumbbell, for a new one: ＋ always means one more set there. A swipe to either side, and ▶ in the plan, go to another Exercise and leave the sets of this one to do. A Superset counts as one, as its Exercises are done in turn. Two Exercises of any Session are made one from the ⋮ of either, in that Session alone, and split again there.
- **How to do an Exercise** is one press on its photo, in both states.
- **The whole plan** is the queue: a swipe up, or ≡. Every Exercise with its photo, how many of its sets are done ("2/3") and a mark for each, the one being done marked, only its sets open, with its rep range and rest as figures behind an icon, ▶ on another to do it next. A press on the one being done, or on the rest's bar, goes back to the player. Its set tables are where any set is typed, corrected or taken away: a press on a ✓ takes it back, with Undo, and a set's sheet deletes it. A planned set can be removed too, in this Session alone, but for the last of an Exercise, which is skipped. An Exercise skipped or swapped out is one dimmed line at the end, one left after some of its sets a line with how many, and a skipped one is brought back from there. Remove, last in an Exercise's ⋮ here and in the player, takes it out of this Session alone, with no line left behind; a skipped one's line has a ⋮ for it. With sets logged a sheet first says how many go with it, and Undo stands for the usual moment either way.
- **Minimised**, by a swipe down, Back or ⌄, the Session runs on under the rest of the app as a mini player above the tabs: what comes next, with a green dot and the set's clock, or the rest counting down in blue in the clock's place with a button that holds it. A press goes back to it.
- What a swipe does has a button too.
- **A Cardio Log** has a pencil and a bin beside its name, in the plan and in a past Session: one opens what was logged to be changed, the other deletes it, with Undo.

## The demo and the Exercise

- **The demo** is the library's two photos, the start and the end of the movement, fading into each other. Each says which it is in its corner, "1 Start" and "2 End". A press holds it, a swipe or a press on a bar shows one of them. With animations off, or on a wide screen, both stand side by side. Each opens full screen, where a tap or a swipe goes to the other and a button turns the photo on its side, twice as large.
- **Over a live Session** the demo is a glance between two sets: the photos, the cues as short ticked lines, and ✕ at the thumb. The instructions take the cues' place once asked for.
- **An Exercise's page** has the demo first, then what it trains as tags, the cues, how it goes, and its Alternatives as a row of photos. The instructions are folded, a step a row and a sentence a line. What changes the Exercise is in the header: a pencil, and ⋮ for Exclude and Reset, or for Delete of a Custom Exercise, which first says which Workout Templates it leaves.

## Reading a report

- The numbers first, each under its icon with an arrow for how it stands against last time. Then the Personal Records, on the one strip that is `tonal`. Then how hard it was, and a row for each Exercise: photo, name, its sets as "60 kg × 8 · 8 · 7" and one arrow.
- An arrow up is better, in `accent`. Down is muted: a Session that fell short is information, not an error. A longer Session is neither, so its arrow is always muted.
- What a mark comes from is behind a press on its row. Sentences are for what no number says.
- Figures stand on one grid (`FigureRow`): a short name with its unit, once, on the left, the figure against the right edge, and before it an arrow with how much it changed. What it was before is said to a screen reader only.

## The set row

Each Exercise of the whole plan is a header and a table of its sets:

```
Barbell Bench Press                         ⋮
Set   Last          kg     reps
1     60 × 8        60     8         ✓
2     60 × 8        [60]   [ 8]      ○
W                   40     10        ✓      ← a warm-up shows its Set Type as the set label
+
```

- One row per set. Load and reps are typed in place, prefilled with the row's PREVIOUS set, the same load and the same reps, seconds or distance, else with the Hard Set just logged. The Progression Suggestion fills nothing: doing more is the user's choice, made at the bar. Tapping ✓ logs the Set Log. A load changed in a set is changed in the sets after it that were to have the same one, once it is logged: a ramp or a back-off set keeps its own.
- PREVIOUS is the last Session's Hard Set at the same position among Hard Sets, each side of a unilateral Exercise counting its own, in `text-muted`, shown as it was logged. A warm-up row has none, so adding a warm-up never shifts the comparison. Tapping it copies it into the row.
- Once a set is logged, its PREVIOUS cell says under last time's set how this one compares: the load where it changed (`+2.5 kg`), the reps where they did (`+1 rep`), both where both did (`+2.5 · −3`), else `same`. More is in `accent`, anything else in `text-muted`: a set that fell short is information, not an error. A set that is a Personal Record gets a trophy in its set column as soon as it is logged, and one with a note the sign of a note; reps left, the note what a bodyweight set effectively moves and the sets of the last three Sessions are read in its sheet, so that a table is only numbers.
- History is reused only within one kind: the PREVIOUS set fills a row, as a prefill or by a tap, only when its Load Type and measure match the Exercise's now. Otherwise the row gets nothing from it and PREVIOUS is plain text. Estimated 1RM and Personal Records never mix in Set Logs of another Load Type or measure either.
- Set Type defaults to Working and RIR to none. Both, and notes, live behind a tap on the set label (a bottom sheet), never as chips on the row.
- A logged row dims its inputs and fills its ✓; the next unlogged row is where focus goes, and it alone sits on `surface`, so that it is found at a glance.
- A length of time is written with its units, "25s", "2m" or "1m 25s", never "1:25" (`src/domain/duration.ts`), and read aloud in words. A Session's own time is in whole minutes. A Cardio Log says "25 min", since "25m" beside a distance would read as metres. The notification's timer stays "01:25": it is Android's own (a paused one is written the same), the only one that counts on while the app does not run, and its format is fixed.
- After ✓ the Rest Timer follows the domain rule (`restAfterSet`), and in the plan shows as a slim bar above the bottom action, with pause and skip, not a panel. A rest is the Set Prescription's duration, or the default for an Exercise without one. In a Superset a rest is due after the last set of a round (`endsRound`), also a round only some of its Exercises still have a set in, and lasts what the last Exercise prescribes, also once that one is skipped; where a skip or a set taken away ends a round, its rest counts from the set logged last; any other set leaves the Rest Timer as it was; where a rest is due and its duration is zero, none starts and the bar goes away.
- The rest adapts to the set just logged (`src/domain/adaptive-rest.ts`): longer after a set to failure, below its rep range or with clearly fewer reps than last time or than the set before, shorter after a warm-up. Noting how hard a set was, or correcting its reps, while its rest runs changes that rest. It says why in one line, and one switch in Settings turns it off. A rest is not made longer or shorter by hand: it is paused, or ended early. Once the rest is over the bar counts the time since, until the next set.
- The rest asks first how many reps were done, prefilled with what Done logged and put right with − and +, then the reps to spare: everywhere else the answer reads "2 reps left" and a plan says "leave 2 reps". The term RIR stands only where a set's sheet and a Set Prescription explain it. The answer gets one line on the next set (more weight, less weight, more reps, or the same), and a button that puts it into the sets left. Nothing changes without that press (`src/domain/set-guidance.ts`). It stands where the question was.
- A set's sheet fits a small screen without scrolling: taking the set away and being done with it are round buttons beside its name, its Set Types stand in one bar, what each of them is stands behind the info icon, in a sentence for someone who never heard of it, and the last times are folded. A drop set and a set to failure are explained, never suggested.
- The Session Report asks how hard the Session was, on five bars that rise from easy to all out. After two answers in a row on the same sets it may offer one change to the Workout Template, a set more or a set less of one Exercise, with its reason and a button (`src/domain/plan-advice.ts`).
- The button at the bottom logs the next set too, saying what it logs, so that a set takes one press of the thumb wherever its row is. It is Finish Session once every planned set is logged, which for an Exercise without a Set Prescription is as many as last time, or three; until then Finish Session is below the Exercises, in one row with Add Exercise and Add cardio, and asks first, as a Session cannot be opened again once it is finished. With an Exercise nobody planned the sets of it always asks.
- What is typed is kept while the app runs: leaving the Session and coming back finds it.
- Nothing moves by itself. A clock keeps its size and its place while it counts ("1m 05s", and the last nine seconds in the middle), and what an answer adds takes the room of the question, or has its room kept, so that no button leaves from under the thumb. In the last minute of a rest the minutes fade and the seconds glide to the middle.
- The live Session has one notification, also on the lock screen. Expanded, it is read at a glance, like a player: the countdown or the set's clock large, beside it which set ("Set 2 of 4", "Rest · next: set 2 of 4", "Rest over · set 2 of 4"), the Exercise, load × reps, why the rest is longer or shorter (in fewer words than on screen), last time's set, and two wide buttons, each a sign and a word: Pause (Continue while paused, when the time stands still) and Start set in a rest, Done and Edit during a set, and Edit and Whole plan for a set that cannot be logged as it reads. Done logs the set as it reads; Edit opens the app at it; Whole plan opens it with the whole plan over the Session. The reps are not stepped there, as the rest asks for them. It stands on the photo of the Exercise to do, a bundled one or a Custom Exercise's own, darkened onto `rest` blue or `set` green so that light text reads over any photo, on a light shade too; without a photo, and for a set logged there until the app has run, on the plain colour. Collapsed it is the clock, the Exercise and one button, the first two in one text ("01:30 · Bench Press") that is set smaller and takes more lines as the name needs, so that it stands whole; the heads-up at a rest's end says "Rest over" where the clock would be. From Android 16 it is a Live Update instead, so that the countdown also stands in the status bar: the system lays it out, with the same words and buttons, and the photo is a small square beside them. A set probably done and not logged is asked about there too, "Done with this set?" in the note, without a heads-up and also while the app does not run. After the last set it is "All sets logged" and "Tap to finish", with no rest, clock or button: nothing is left to rest for. Its buttons work while the app does not run. It has no progress bar, which only a running app could move. It taps once 10 seconds before the rest ends, and at the end twice, lightly, with one small ding of the app's own; Settings switches the vibration and the sound. An alert that would come late is left out: nothing sounds in the middle of a set.
- The Session's time, over the player and in the strip above the tables, is in the color of its pace, behind a small clock that differs too: sage on pace, amber when it takes long, blue when it goes fast, plain before the first set. It says no more than that. A press opens a sheet with the time so far, the length expected, when it ends, how that was worked out, and the choice of another length for this Session (`src/domain/session-length.ts`). A freestyle Session is only ever judged long, and only against a length chosen: it ends when the user says so. A Workout Template shows about how long its sets take, and takes a length of its own.
- A strip above the tables says where the Session stands: its time, sets done of those planned, and an arrow with the volume against last time's same sets.

## Training Days

- A Program is an order of workouts first. Its Training Days are optional, set in one sheet of the Program Builder or from Train, and without them nothing about a day is shown anywhere.
- The Program Builder writes a Program out as Markdown for a language model or a coach, from the ⋮ of its page, once it has an Exercise. Its Sessions and the body weight go along only when switched on: both are off each time, since the text leaves the phone.
- A Planned Day is an offer. Today stays today after its time has passed, and a day that went by untrained moves the workout on to the next Training Day without a word: nothing says missed, late or overdue. An unfinished Session shows no Planned Day.
- Pushing back takes one press, says where the workout went and can be undone. It moves that workout only. The days further off are in the sheet behind the day itself.
- There is one Reminder for a Planned Day, a set time before it: the workout, its time and how many Exercises. A tap opens its Start; "Tomorrow" pushes it back without opening the app. It leaves by itself at midnight. Leave to notify is asked when Training Days are saved, never before.

## Secondary actions

The screen shows what is touched every time; everything else is one tap away.

- **Defaults first.** Pick the value most people want (Working set, no RIR, the Gym Profile's plates) and show it as text, not as a choice.
- **⋮ menu or long press** for actions on a thing: rename, duplicate, reorder, start, delete. Never a row of buttons under every item.
- **Bottom sheets** for a choice with more than three options (Set Type, RIR, Equipment, swapping an Exercise). Chips only for a view or a filter the user flips often, on one line that scrolls sideways.
- **Reorder by dragging** a handle, not with Move up / Move down buttons.
- **Destructive actions** are the last menu item, in `danger`, with an undo snackbar instead of a confirmation dialog where the data can be restored. Where it cannot, a sheet asks: the question comes over the screen and never opens within it, which would push what is there about. Removing an Exercise with sets logged from a live Session does both, as one press would otherwise take a whole Exercise's work away.

## Finding an Exercise

An Exercise is found the same way wherever one is looked for: adding to a Session or a Workout Template, the library, a name in an import (`ExerciseFinder`).

- **A swap** offers the Alternatives first, and the search for any other.
- **Before typing**, what is likely wanted: the Favorites, what was done beside today's Exercises last time, the recent ones with their best set, the common ones, then the rest.
- **The search forgives**: any order of words, short names ("db bench", "rdl"), plurals, a slip of the finger. The best match is first, and it says when only the Gym Profile's Equipment hides it.
- The search field stays at the top. Muscles are a row of small photos, each of an Exercise typical of it (`src/domain/filter-photos.ts`), with the name under it and a ring and a tick on the chosen one; the kinds of Equipment are the same. Before the muscles stand two tiles for what is the user's own, Favorites and Recent, and the muscles chosen last come first. Everything set rarely (Equipment, show all, Excluded Exercises) is behind one filter button that counts what is on; Equipment and show all stay on for the next search.
- **A star** on an Exercise's page and on its row in the library makes it a Favorite.
- **Rows stand apart**, at least 72 dp each: the photos are told apart at a glance, and a thumb meets one row.
- **A press on a row does what one came for** and leaves: add, swap, open. ＋ gathers several. The photo with a ▶ shows the Exercise and does nothing else.

Cardio is few enough to choose from tiles, those done last first, and then starts from last time's values, so it does not say them again. The minutes are its number, between − and +, over the usual ones in one bar; the distance stands under them in the same way, smaller, and the intensity is three gauges.

## Navigation

Bottom tabs, three of them, each a stack:

| Tab      | What it is for                                                    | Opens on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Train    | Doing the workout and seeing what you did, as one timeline        | Next Up: the next Workout Template of the active Program over the photo of its first Exercise, and one Start button, which begins the Session at once; only with several Gym Profiles does it ask first which one. Its Planned Day stands on the photo ("Today 18:00"), and a calendar beside Start pushes it back a day; without Training Days that calendar sets them. With nothing planned it offers a Starter Program instead, with no active Program the choice of one, and for a Workout Template without Exercises to add them. Below it, the days of this week with a Session, those still planned as rings, and the Weekly Review in one card, then past Sessions by month, newest first, each opening its Session Report. The app opens on a live Session; once left it is a card here and a mini player everywhere else. The header holds Programs (the Program Builder and the Exercise library) and a gear for Settings, as icons, the gear the quieter one. |
| Body     | Body weight on its own                                            | The Trend Weight, as large as a number gets, with its weekly change; its chart; Record a Weigh-in (one tap).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Insights | Whether training and body weight are on track, and what to change | Overview: this week's Insights from the Best-Practice Check against the Goal Profile, a card a subject with bars against the range, and the Trend Weight against its target weekly change. The four views stand on one line, all in sight: Overview; Weeks, the last twelve in Hard Sets per muscle, volume or cardio; Exercises, the progress of each; and Records, the heaviest load and the most reps of every Exercise with the newest first; twelve weeks are columns with the shown week's figure large, and a number that can be drawn is. Each recommendation is an Insight that states its reason and the range; where the range comes from is recorded in the code and `docs/research/`, not on the screen.                                                                                                                                                                                                                                                     |

- Settings (units, the first day of the week, Gym Profiles, Goal Profile, Import, Backup, Report a bug) is set once and opened rarely: it sits behind the gear on Train, two taps deep, never as a tab. Each setting is one row that says its value and opens its choices in a sheet, in three groups: training, rest and data.
- A bug report asks one thing, what went wrong. The picture of the screen is taken before the menu opens over it and attached unasked, with a ✕ to leave it out and a press to see it whole; what will be sent is folded. From Settings it is about the screen Settings was opened from.
- Diet recommendations come from Trend Weight against the Goal Profile ("losing 0.3 %/week, Fat Loss target 0.5–1 %"). The app logs no food, so it gives no calorie or macro advice.
- The Weekly Review is of the last completed week, never the one under way, and says so: "Last week" and its dates, on the review and on the rows that lead to it, on Train and in Insights. After a week without sets or cardio one line stands where Hard Sets and cardio would be, saying why they are not there, and a button leads to this week in Insights.
- Every header shows a human title ("Push A", "Bench Press"), never a route.
- No hub screen of cards pointing at other screens: the tabs are the hub.
- The ⋮ in the header holds only actions about the whole screen.

## Empty and first-run states

One line saying what is missing and one button to fix it, inside the list where the content would be. Where nothing is wrong, as with no past Sessions, one quiet line and no button. No illustration-sized icons, no card around an empty state but Train's Next Up, which stands where the workout will. First run asks only what the first Session needs, one question a screen, each with a way back to the one before; a Gym Profile's preset is taken as it is, and only a blank one is filled in there. The rest waits until a screen needs it.

## Text

Short, concrete, in the glossary's words. Labels are nouns ("Load", "Reps"), buttons are verbs ("Start", "Finish", "Add"). No exclamation marks, no encouragement copy, no explanations of what a control obviously does. Numbers carry their unit once per column header, not in every cell.

A small grey line under something has to earn its place: it goes, or becomes an icon, a date or a number, unless a beginner would be lost without it or it prevents a mistake (privacy, data that is destroyed, units). What a screen reader still needs moves to the accessible name; a target range is the target sign and its figures (`TargetRange`).

## Leave out

- Cards around single items, cards inside cards, a card around a whole screen.
- More than one `accent` action on a screen.
- A word on a button beside each item of a list where an icon says it: edit, duplicate, delete and undo are round icon buttons with an accessible name.
- Rows of buttons under every item; pills as actions (a pill is a choice, a Chip).
- Outlines around buttons, fields and cards: a fill says it. The faint light on the rim of glass and cards is not one.
- Chips for a choice the user makes on fewer than one set in ten.
- Duplicate information: the Exercise name in both the header and a caption, the screen title in the content.
- Words where a sign everybody knows says it: play, pause, next, close, edit, delete, undo and search are icons with an accessible name. A word stays where the icon would have to be learned.
- Decorative icons beside text that already says it.
- Explanatory paragraphs on a screen; put rare explanations behind an info icon.
