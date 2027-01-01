# Style guide

How TrainingTracker is built: dark, calm, one thing large. What to build and what to leave out is `DESIGN.md`. Every screen is built from the tokens and the primitives in `src/components/ui/` described here. It binds agents: `AGENTS.md` lists it under Read first, review judges against it, and `bun run guards` rejects raw palette colors and react-native controls a primitive replaces.

## Theme

Dark only. `app.json` sets `userInterfaceStyle: "dark"`, light status bar and navigation bar buttons, and a `bg` splash screen. There is no light theme and no `dark:` variant.

## Color

### Color tokens

The only colors Tailwind knows (`src/theme/tokens.json`). Where a prop needs a value instead of a class, import `colors` from `src/theme`. The logo alone has shades of its own, in `scripts/generate-logo.ts`.

| Token            | Value     | Use                                                                            |
| ---------------- | --------- | ------------------------------------------------------------------------------ |
| `bg`             | `#0F1211` | Screen background                                                              |
| `surface`        | `#1A1F1D` | Cards, sheets, the tint of glass                                               |
| `surface-raised` | `#262D2A` | Controls: secondary buttons, fields, steppers, an unselected Chip              |
| `border`         | `#353D39` | A line between two things that share a surface                                 |
| `text`           | `#EEF1EE` | Primary text                                                                   |
| `text-muted`     | `#A8B1AC` | Labels, secondary text, previous performance                                   |
| `text-subtle`    | `#7D8782` | Large text only; disabled icons                                                |
| `accent`         | `#8FB996` | The one primary action per screen, Personal Records, progress                  |
| `on-accent`      | `#0F1211` | Text and icons on `accent`                                                     |
| `tonal`          | `#24352A` | What is on or done: the tab shown, a chosen stage of a Scale, a logged set's ✓ |
| `on-tonal`       | `#C4DFC9` | Text and icons on `tonal`                                                      |
| `chosen`         | `#C4DFC9` | The fill of a chosen Chip, told from the others at a glance                    |
| `on-chosen`      | `#0F1211` | Text and icons on `chosen`, and on a `warning` ground                          |
| `rest`           | `#203C54` | The ground of a running rest, wherever it shows, and of nothing else           |
| `set`            | `#20402D` | The ground of a set under way, wherever it shows, and of nothing else          |
| `danger`         | `#EC9089` | Destructive actions and errors                                                 |
| `danger-tonal`   | `#3A2523` | Fill of a destructive Button                                                   |
| `warning`        | `#D9AC66` | Something needs attention, e.g. an unfinished Session                          |
| `info`           | `#8AB2D0` | Neutral information                                                            |

`accent` marks the one primary action per screen, Personal Records and progress. It is never decoration: not for links, selection or headings. A rest is blue: its ground is `rest` and its `ProgressBar` `info`, so that a glance tells it from a set, whose ground is `set`. What is chosen or done is `tonal`, the same green nearly put out, so that a screen full of logged sets still has one thing that calls for a press.

### Allowed text and background pairs

Every pair meets WCAG AA: 4.5:1 for body text, 3:1 for large text. `src/theme/theme.test.ts` reads this table and computes each ratio, so a new pair goes here first. "large" means `heading` size and up in the display font (`heading`, `title`, `timer`, `display`).

`rest-photo` and `set-photo` are the Session notification's grounds: the Exercise's photo drawn at a quarter onto `rest` or `set`, measured over a white photo, the brightest there is. `on-accent` on `info` is its Start set button.

A disabled control gets no exception: its label, its body text and its read-only values are `text-muted`, never `text-subtle`.

`tests/ui-contrast.test.tsx` renders each state of each primitive against this table, and `src/theme/screen-contrast.test.ts` reads the classes of each state of the screens and other components, taking a background from the same file only. Neither measures the momentary dimming of a pressed control, the platform's own color for text that names none, or what a color prop draws (icons, a placeholder outside the primitives).

| Text          | Background                                                                           | Sizes |
| ------------- | ------------------------------------------------------------------------------------ | ----- |
| `text`        | `bg`, `surface`, `surface-raised`, `tonal`, `rest`, `set`, `rest-photo`, `set-photo` | any   |
| `text-muted`  | `bg`, `surface`, `surface-raised`, `tonal`, `rest`, `set`                            | any   |
| `text-subtle` | `bg`, `surface`, `surface-raised`                                                    | large |
| `accent`      | `bg`, `surface`, `surface-raised`, `tonal`, `set`                                    | any   |
| `danger`      | `bg`, `surface`, `surface-raised`, `tonal`, `set`                                    | any   |
| `warning`     | `bg`, `surface`, `surface-raised`, `rest`, `set`                                     | any   |
| `info`        | `bg`, `surface`, `surface-raised`                                                    | any   |
| `on-accent`   | `accent`, `info`                                                                     | any   |
| `on-tonal`    | `tonal`                                                                              | any   |
| `on-chosen`   | `chosen`, `warning`                                                                  | any   |
| `danger`      | `danger-tonal`                                                                       | any   |

## Type

Geist, in three weights with tabular figures. It comes from `@expo-google-fonts` and the root layout loads it before the first screen renders (`src/theme/fonts.ts`). Pick a weight by class, never with `font-bold`: Android would fake it. The larger a size, the tighter its letters: the size classes set it.

| Class          | Family          |
| -------------- | --------------- |
| `font-display` | Geist Bold      |
| `font-body`    | Geist Regular   |
| `font-strong`  | Geist Semi Bold |

| Size           | dp  | Use                                                  |
| -------------- | --- | ---------------------------------------------------- |
| `text-display` | 64  | One number that is all a screen is about             |
| `text-timer`   | 40  | The Rest Timer's countdown beside other things       |
| `text-title`   | 26  | The name of what the screen is about, key numbers    |
| `text-heading` | 19  | Section and card headings                            |
| `text-row`     | 17  | The primary action; the numbers of a set table's row |
| `text-body`    | 16  | Everything read                                      |
| `text-caption` | 13  | Labels and metadata                                  |

## Glass

The header, the tab bar and the mini player are `Glass` (`src/components/ui/Glass.tsx`): what scrolls under them shows through, blurred and darkened with `surface`. Glass is for what floats over a screen and leaves again, never for what is part of it. `src/theme/theme.test.ts` holds `text`, `text-muted` and `accent` on it to 4.5:1 over the brightest thing that can pass under. Android before 12 cannot blur: there the glass is nearly solid.

- A card is `surface` at 80%. It, a sheet, a round button and the glass itself catch the light on a hairline edge, `GLASS_EDGE`; nothing else has one.
- Every screen has a light at its top, from `Screen`: `tonal` fading into `bg` by 280 dp, for the glass and the cards to show themselves against. No other gradient is decoration.
- A gradient has two stops. With more, over a photo, the CI emulator's graphics driver crashed.

## Layout

- 4-point spacing grid: Tailwind's spacing scale, where `1` is 4 dp (`metro.config.js` sets a 16 dp rem).
- Corners shrink as things nest: a sheet's top 28, `rounded-card` 24 (cards), `rounded-control` 16 (every button, fields, steppers), `rounded-cell` 14 (a cell of a table, an icon's tile). Only a Chip, which is a choice, and round icon buttons are `rounded-full`.
- Things are set apart by their fill, one step lighter than what they sit on (`bg`, `surface`, `surface-raised`), not by an outline. The hairline of glass is light on its rim: it never says what can be pressed.
- Touch targets are at least 48 dp (`TOUCH_TARGET`); a button is 48 dp (`BUTTON_HEIGHT`), the primary action at the bottom 52 dp (`LARGE_BUTTON_HEIGHT`, `Button size="large"`), the live Session's ⏮, ⏭ and pause 56 dp (`LARGE_TOUCH_TARGET`) and its Done and Start 64 dp (`PLAYER_BUTTON_HEIGHT`, `Button size="player"`), and a set's ✓ 48 dp (`CHECK_TARGET`), drawn 36 dp. A touch never leaves its parent's bounds, so hit slop cannot widen a control past a cell that just fits it: a set table's cells are each as big as their press area, drawn smaller inside, and its rows touch, which leaves 12 dp between what shows.
- The primary action sits at the bottom, in thumb reach, full width: pass it as `Screen`'s `footer`. In a live Session's plan the footer holds, from the top: the undo snackbar while there is one, the Rest Timer (a `ProgressBar`, why the rest is not the prescribed one, then one slim row of the countdown, pause and skip; once the rest is over, the time since and Close), and one button: it logs the next set and says what it will log ("Log 60 kg × 8 reps"), or, once every planned set is logged, it is Finish Session. The row never wraps and only that button is below it, so both stay in the bottom third of a short screen. Before the last set Finish Session is a secondary button below the Exercises, in a row of three with Add Exercise and Add cardio (`Button size="stacked"`), and asks when planned sets are left.
- Above its tables, a live Session's plan keeps one line in `Screen`'s `header`: its time, the sets done of those planned, and the volume so far against last time's same sets, over a `ProgressBar`.
- A live Session's plan draws each Exercise as a set table, not a card: a row for each set, under the columns Set, Last, load, amount and ✓, which needs no heading. Set and Last are the quiet ones; nothing is written between or under the rows but why a set cannot be logged. The accent is logging the set expected next, which its ✓ and the button at the bottom both do; once every prescribed set is logged, it is Finish Session.
- An Exercise is shown by its photo wherever one is chosen or done: `ExerciseThumb` beside its name, `ExercisePhoto` filling the box around it (`src/components/ExercisePhoto.tsx`). Both mute it to the app's colours; never draw a library photo with a bare `Image` in a list. Text over a photo stands on a fade to `bg` or a `bg/70` pill.
- How a section's numbers are counted is behind the info icon of its `ExplainedHeader` (`src/components/ExplainedHeader.tsx`), not a paragraph above them. A number that has a range or a list to stand in is a `BarRow`. A range's source is never on a screen: it is in the code beside the rule and in `docs/research/`.
- The header (48 dp under the status bar; 60 dp at the root of a tab, where the tab's name stands at `text-title` over the day and date) and the tab bar (56 dp) float over the screen, take no room from it, and leave together as it is read on. They are back when it is scrolled back, at its top, at its end and on the next screen. With a screen reader on they stay.
- Only the live Session goes without a header: `RoundButton`s in its corners do the header's work.

## Feedback

A light haptic impact (`expo-haptics`) on primary actions and on whatever logs sets or puts them in, such as adding warm-ups. `CheckButton` and `Button variant="primary"` do it, and `haptic` asks it of another Button; don't call haptics from screens. No decorative animation.

## Icons

One set: `MaterialCommunityIcons` from `@expo/vector-icons`, through the primitives' `icon` props. An icon stands alone where everybody knows its sign: play, pause, next, close, edit, delete, undo, search, add, ✓, ⋮ and the gear. It then has an accessible name that says it in words. Any other icon supports a label and does not replace it.

A sign has one meaning across the app, and a thing has one sign. Look here before choosing one:

| Sign                                 | Means                                             |
| ------------------------------------ | ------------------------------------------------- |
| `check`                              | Done or chosen, never a bullet                    |
| `run`                                | Cardio; `heart-pulse` is the General Fitness goal |
| `dumbbell`, `repeat`, `weight`       | Sets and Exercises, reps, load and volume         |
| `timer-outline`, `timer-cog-outline` | Rest and a time held, the rest that adapts        |
| `link-variant`                       | Superset                                          |
| `skip-next`, `swap-horizontal`       | The next Exercise, another one in its place       |
| `tune-variant`, `filter-variant`     | Options of a set, filters of a list               |
| `chevron-up` to `chevron-triple-up`  | Training Experience, as a rank                    |
| `trophy`                             | A Personal Record                                 |
| `scale-bathroom`                     | Body weight                                       |

No icon is better than one that has to be explained: a muscle, a Movement Pattern and helping sets are told in words.

## Charts

victory-native charts, in token colors from `colors`: the smoothed or derived series is a line in `info` (while it has a single point, a ring in `info` around that day's dot), the raw measurements are dots in `text-muted` (a series charted alone marks its own points with dots in `info`), grid lines are `border` and axis labels `text-muted` in Geist at caption size. Sit a chart in a `Card` with a caption saying what the dots and the line (or ring) are. The canvas says nothing to a screen reader, so the box around it is `accessible` and describes what is charted. `src/components/WeightChart.tsx` and `src/components/OneRepMaxChart.tsx` are the examples.

## Primitives

All in `src/components/ui/`. Screens compose them; a screen that needs something they cannot do changes the primitive and this guide, rather than styling its own copy.

### Screen

The root of every screen: `bg` background, 16 dp padding, scrolls, keeps taps working while the keyboard is open, and pins `footer` to the bottom. What scrolls passes under the header, the footer and the tab bar, and its first and last lines come clear of them. Android draws the keyboard over the app without resizing it, so the screen ends above the open keyboard: the footer stays in reach, and what scrolls can be scrolled above it. `header` stays above what scrolls, for what must be seen all the way down, as a live Session's progress is; it gives way to the open keyboard, unless `headerStays`, as a search field must, and what scrolls then ends at the footer instead of passing under it. For a list too long to draw at once, pass `scroll={false}` and fill the screen with a `ScreenList`, a `FlatList` that knows the bars; what goes above its rows is its `ListHeaderComponent`. Pass `topInset` when there is no header.

The header itself is `ScreenFrame`, which `glassStack` (`src/components/navigation.tsx`) puts around every screen of a stack: a screen only sets its `title` and, with `headerActions`, its `headerRight`.

```tsx
// Do: the primary action in the footer.
<Screen footer={<Button variant="primary" label="Start Session" onPress={start} />}>…</Screen>

// Don't: a hand-made page, with the action somewhere in the middle.
<ScrollView className="flex-1 bg-bg">…<Button label="Start Session" onPress={start} />…</ScrollView>
```

### Card

Groups what belongs together on `surface`, with the 24 radius and 20 dp of padding.

```tsx
// Do: one card per thing.
<Card><SectionHeader title="Next Up" /><Text className="font-body text-body text-text">Upper A</Text></Card>

// Don't: cards inside cards, or a card around the whole screen.
<Card><Card>…</Card></Card>
```

### Button

An action with a visible label. `variant="primary"` (the default is `secondary`) is the one `accent` action of a screen and gives the haptic; `secondary` for the rest; `danger` for what destroys data. `name` completes the accessible name, e.g. "Discard Upper A"; `accessibilityLabel` replaces it, e.g. "Finish Session" for "Finish". `size="large"` is 52 dp, for a screen's primary action; its label stays on one line, shrinking to fit, and grows with the system's text size only as far as the 52 dp holds. `size="player"` is the live Session's Done and Start: 64 dp, round, with a large icon; `bare` leaves out its words where the icon says it, as ✓ does, and keeps `label` as its name. `size="link"` is the smallest, a few small words without a ground but with a full press area, for the way few go beside the one most do. `size="stacked"` has its icon over a short label, 52 dp high, for a row of three of equal weight. `size="compact"` keeps its label on one line at a regular button's height, for a row of short ones. `haptic` is for a secondary action that logs sets (see Feedback). For navigation, `role="link"` inside a `Link asChild`, which gives it the press.

```tsx
// Do
<Button variant="primary" label="Record set" name={exercise.name} onPress={record} />
<Button variant="danger" label="Discard Session" name={title} onPress={discard} />

// Don't: two primary actions competing, or a Pressable styled by hand.
<Button variant="primary" label="Save" onPress={save} /><Button variant="primary" label="Cancel" onPress={cancel} />
```

### NumberDisplay

A number to be read at a glance, in the display font with tabular figures, with its label and unit. `size="display"` (default) for the one number of a screen, `size="title"` for summaries, `size="heading"` for figures side by side in columns, `size="row"` for a number in a set table's row (a 36 dp box in a 48 dp press area; the column says what it is, so `label` is only its accessible name, and `muted` dims a logged set's); `highlight` paints it `accent` for a Personal Record or progress. Leave `label` out when the row or column around the number says what it is, on screen and to a screen reader, as a `ListRow`'s `trailing` or a column of figures does; `align="end"` (default `center`) right-aligns it in a column. A unit that does not fit beside its number wraps below it; with `oneLine`, for figures side by side, both are made smaller instead. With `onChangeText` the number is typed straight into, as a set's load and reps are (`onBlur` says the field was left): a tap that brings the keyboard up selects all of it, so what is typed replaces it; `label` (with its unit) and `name` make its accessible name, e.g. "Reps Bench Press". Use `NumberField` instead where steppers help.

```tsx
// Do
<NumberDisplay label="Load" value="100" unit="kg" />
<NumberDisplay label="Reps" name={exercise.name} value={reps} onChangeText={setReps} />
<ListRow title="This week" trailing={<NumberDisplay value="750" unit="kg" size="title" />} />

// Don't: highlight an ordinary number, or set a number in body text.
<NumberDisplay label="Load" value="100" highlight />
```

### CheckButton

The ✓ of a set row: `state="next"` for the set expected next (`accent`), `open`, an empty ring, for any other still to log, `logged` once saved (`tonal`: a press takes it back, a long press opens the set's sheet). A light haptic on press, a 48 dp box with a 56 dp press area.

```tsx
// Do
<CheckButton state="next" accessibilityLabel="Log set 1 Bench Press" onPress={log} />

// Don't: a second accent ✓ on the same screen.
```

### PressArea

A composed thing pressed as one, such as an Exercise's photo with its name and its sets: use it only where no `ListRow`, `Button` or `Chip` draws what is needed. At least 48 dp high; without `onPress` it is only read. `expanded` says whether it shows what it opens, and `selected` which of several is shown.

```tsx
// Do: say all of it in the label.
<PressArea accessibilityLabel="Next, set 2 of 3: Bench Press, 60 kg × 8 reps" className="flex-row rounded-card bg-surface" onPress={open}>
  <ExerciseThumb exerciseId={id} />
</PressArea>
```

### RoundButton

An action whose icon says it all, on a disc of 48 dp, or 56 dp with `size="large"` for what is pressed mid-set in the live Session: a pencil edits, a bin deletes, two sheets duplicate, a bent arrow undoes. `look="glass"` (the default) is for the corners of a screen that has no navigation header, where it also stands on a photo, and for the info icon beside a heading; `plain` stands beside what it acts on, `chosen` is for one that has taken what it stands beside (＋ turned to ✓), and `danger` is for what destroys data. `count` puts a number on its corner, for how many filters are on. `accessibilityLabel` says what it does, and to which item.

```tsx
// Do
<RoundButton icon="close" accessibilityLabel="Close plan" onPress={close} />
<RoundButton look="plain" icon="pencil-outline" accessibilityLabel="Edit set 2 Bench Press" onPress={edit} />

// Don't: for an action whose icon needs guessing, such as Activate or Compare: that is a Button.
```

### NumberStepper

One number of the set to do, in a tile half the screen wide: its unit above, the number as large as its `digits` let it be, and under it − and +, each half the tile wide and 48 dp high. `compact`, above an open keyboard on a short phone, makes all of it less high. Two tiles side by side share the `digits` of the longer number, so that both are drawn at one size. A tap on the number types it. At most two on a screen, in a row, and only for the numbers of a set in the live Session. One number alone is a `FigureStepper`; a form uses `NumberField`.

```tsx
// Do
<NumberStepper label="Reps" name="set 1 Bench Press" unit="reps" value={reps} onChangeText={type} onStep={step} />
```

### FigureStepper

One number between its − and its +, with its unit under it: `large` for what a screen is about, as the minutes of a Cardio Log are, `small` for one that goes with it and lines up under it. A tap on the number types it. `label` is the whole accessible name.

```tsx
// Do
<FigureStepper label="Duration (min) Rowing" unit="min" value={minutes} onChangeText={type} onStep={step} />
```

### CellButton

One short cell of a set table, such as the set column or the previous set: a button 48 dp high and as wide as its column with `onPress` or `onLongPress`, plain text without. `muted` for what is not typed this time. `detail` is a second, smaller line, such as how the set just logged compares, and `progress` paints it `accent` where that is progress; `accessibilityLabel` says it too.

```tsx
// Do
<CellButton muted text="60 × 8" accessibilityLabel="Previous set 1 Bench Press: 60 kg × 8 reps" onPress={copy} />
<CellButton muted text="60 × 8" detail="+1 rep" progress accessibilityLabel="Previous set 1 Bench Press: 60 kg × 8 reps, now +1 rep" />
```

### ProgressBar

How far something is, `value` from 0 to 1, as a bar 6 dp high filled in `accent`, which here is progress; `tone="info"` for a rest running, which is not. It only draws, and a screen reader passes it by: the same always stands beside it as text.

```tsx
// Do: with the numbers it draws.
<Text className="font-body text-caption text-text-muted">3 of 12 sets</Text>
<ProgressBar value={3 / 12} />

// Don't: alone, or for a value that is not progress towards an end.
<ProgressBar value={load / maximum} />
```

### BarRow

One line of a list of amounts to be compared at a glance: a name with an optional `detail` under it, a bar and the number. `range` marks on the bar where the amount should be, and the fill turns `warning` past it; without a range the bar is as full as `value` is of `most`. A screen reader reads the row as one, by `accessibilityLabel`. `overIsFine` keeps the bar in `accent` past its range, where more is no fault, as with cardio.

```tsx
// Do
<BarRow label="Chest" detail="Add 7" text="3" value={3} range={{ min: 10, max: 20 }} accessibilityLabel="chest: 3 Hard Sets, target 10–20: add 7" />

// Don't: a sentence for each amount.
<Text>chest: 3 Hard Sets a week, Hypertrophy target 10–20: add 7</Text>
```

### Columns

Amounts over time, one column a week, oldest first: for the shape of the weeks, not for reading each. The figure of the `selected` one stands beside them in text, and `range` is a band behind them; more than it is no fault, as in a `BarRow` with `overIsFine`. Each column says its week and amount to a screen reader. For amounts of different things, `BarRow`.

```tsx
// Do: the week's figure large, the weeks before it as columns.
<Columns columns={weeks} selected={thisWeek} />

// Don't: a row of text for each of twelve weeks.
```

### Scale

A question answered by how far along a bar the answer is: up to six stages of equal width in one bar, one press each, 48 dp high. `filled` fills every stage up to the chosen one, for how much of something, in the `tone` the answer calls for; without it only the chosen stage is marked. A stage without `text` is named beside the question once chosen; `icon` puts a sign everybody knows on it, or stands over its `text`. `rising` makes each stage a bar taller than the one before, for how hard something was: the shape says which way is more. `tone="chosen"` is for a choice of one, such as how many minutes or reps to spare, filled as a chosen Chip is. `small` is for two to four short words that are all to be in sight on one line, such as the Set Types.

```tsx
// Do
<Scale filled rising tone="info" stages={efforts} selected={session.effort} onChoose={answer} />

// Don't: for more words than fit one line, which are Chips.
```

### IconHeader

A card's heading behind the icon of what the card is about, where several cards stand under each other. `action` stands at its end, such as the range its bars are held against (`src/components/TargetRange.tsx`).

```tsx
// Do
<IconHeader icon="dumbbell" title="Hard Sets" action={<TargetRange text="10–20" spoken="Target 10–20 sets per muscle a week" />} />

// Don't: a grey line of text under the heading for the range.
```

### TextField

A labelled single-line or multi-line text input. The label is its accessible name; `error` shows below it. Takes `TextInput`'s props. `tall` gives a multi-line one the room of a few lines from the start, where writing is the screen's job.

```tsx
// Do
<TextField label="Program name" value={name} onChangeText={setName} error={problem} />

// Don't: a placeholder as the only label.
<TextInput placeholder="Program name" />
```

### SearchField

What a list is searched for: a magnifier, the text and a ✕ that empties it and keeps the keyboard. `label` stands in it until something is typed and is its accessible name; there is no label above, as the magnifier says it. Put it in the `header` of a `Screen` with `headerStays`, so that it stays while the results scroll. `autoFocus` only where typing is what one comes for.

```tsx
// Do
<Screen scroll={false} headerStays header={<SearchField label="Search exercises" value={search} onChangeText={setSearch} />}>

// Don't: a search field that scrolls away with its results.
```

### NumberField

A number with − and + steppers, for load, reps and other bounded values. `value` is the field's text (`""` when empty) and `onChange` gives it back as typed: typing is never clamped or rounded, so the screen reads it (`typedNumber` in `src/domain/units.ts`) and judges what is shown. `min`…`max` bounds what the steppers write, and `integer` keeps that whole, for values such as reps; the steppers are off while the text is not a number. `inline` puts the label beside a narrower field, for one of several numbers in a form. Pass `autoFocus` on a screen whose one job is this number, and `onSubmit` to act on the keyboard's done key. On Android the field selects its text on focus only once, so a relayout while typing never replaces what is typed. A drag that starts on the field scrolls the sheet or screen around it: keep its input `multiline`, as a single-line centred one keeps the drag on Android. `start={null}` turns the steppers off while the field is blank, where any number would be a guess, such as a first body weight.

```tsx
// Do: the step the Gym Profile can actually load.
<NumberField label="Load (kg)" value={load} onChange={setLoad} min={0} max={500} step={2.5} />

// Don't: a TextField with a numeric keyboard for a number.
<TextField label="Reps" keyboardType="number-pad" value={reps} onChangeText={setReps} />
```

### TimeField

A time of day on a 24 hour clock, in minutes after midnight: the hour and the quarter of an hour, each between − and +. It goes on past midnight either way. The hour stands above the minutes where the two do not fit side by side. For when something is planned; a length of time is a `NumberField`.

```tsx
// Do
<TimeField value={time} onChange={setTime} />

// Don't: a time typed as text.
<TextField label="Time" value="18:00" onChangeText={setTime} />
```

### ListRow

One item of a list: title, optional subtitle, icon and trailing content. `leading` takes the icon's place: an Exercise's `ExerciseThumb`. With `onPress` the whole row is the button; with `role="link"` inside a `Link asChild` it is the link. `accessibilityLabel` replaces the accessible name, e.g. "Swap to Hack Squat". With `selected` the row is one of several to choose between (a radio button, marked in `on-tonal`, never `accent`, with no chevron): for options too long or too detailed for a `Chip`, such as suggested Exercises. `tone="danger"` draws the title in `danger`, for a row that destroys data; `chevron={false}` drops the chevron of a pressable row that has controls of its own beside it, such as a drag handle and a ⋮. `oneLineSubtitle` keeps a summary on one line, shrunk and then cut off, for a row whose press shows it in full, as an Exercise Slot's Set Prescription is. `titleLines` limits the title, for a list whose rows are to stay alike, and `marked` lets the parts of it that were searched for stand out in `text` from the rest in `text-muted`. `expanded` is for a row that opens in its place: its chevron points down, and up while it is open.

```tsx
// Do
<ListRow icon="dumbbell" title="Back Squat" subtitle="Barbell · Quadriceps" onPress={open} />

// Do: one of several to choose between.
<ListRow title="Hammer Curls" subtitle="99% match · Biceps" selected={chosen === id} onPress={() => choose(id)} />

// Don't: a small "Open" link inside a row that does nothing itself.
<ListRow title="Back Squat" trailing={<Button label="Open" onPress={open} />} />
```

### Chip

A pill for choosing: `role="radio"` (default) for one of several, `role="checkbox"` for any number of them, with a + where it is off and a ✓ where it is on. Selected is filled `chosen`, never `accent`; disabled, an unselected label is `text-muted`. `accessibilityLabel` replaces the accessible name when the group gives it its meaning, e.g. "Equipment barbell". `round` is for a label of one letter, a weekday's: a circle without the sign, whose `accessibilityLabel` is the whole word.

```tsx
// Do
{
  SET_TYPES.map((type) => <Chip key={type} label={type} selected={type === setType} onPress={() => setSetType(type)} />);
}

// Don't: a Chip as an action.
<Chip label="Delete" selected={false} onPress={remove} />;
```

### Tag

A fact in a word or two: a muscle, the Equipment, "Excluded". The word is enough: no sign stands for "Abdominals" or "Horizontal push", so a Tag has an `icon` only where everybody knows it for the word, as the crossed eye of Excluded. It is read and never pressed, so it is square where a Chip is round. `tonal` for the ones that matter most, `warning` for what needs attention. `accessibilityLabel` adds what kind of fact it is.

```tsx
// Do
<Tag tone="tonal" label="Chest" accessibilityLabel="Primary muscle chest" />

// Don't: a choice, which is a Chip.
<Tag label="Chest" accessibilityLabel="Filter by chest" />
```

### ChipRow

Chips on one line that scrolls sideways, fading out where more follow: filters, and choices whose number the user decides, such as Gym Profiles. The views of a screen stand in a small `Scale` instead, all in sight: at most four, of one word each. At most two such rows on a screen. A form whose choices are all wanted in sight wraps its Chips in a `flex-row flex-wrap` instead.

```tsx
<ChipRow label="Gym Profile">
  {profiles.map(({ id, name }) => (
    <Chip key={id} label={name} selected={id === chosen} onPress={() => choose(id)} />
  ))}
</ChipRow>
```

### PhotoTile

A filter known by its photo rather than its word: a photo 64 dp high as wide as what holds the tile, its name on one line under it, and on a chosen one a ring in `chosen` with a tick. In a row that scrolls sideways or a grid of three.

```tsx
// Do
<PhotoTile label="Chest" accessibilityLabel="Muscle chest" photo={<ExercisePhoto exerciseId={id} />} selected={on} onPress={toggle} />

// Don't: for choices no photo tells apart, which are Chips.
```

### BottomSheet

A choice with more than three options (`DESIGN.md`), or a few fields: a `title` and its rows on `surface` under a grab bar, from the bottom of the screen. `action` stands beside the title: round buttons for what is done to the whole of what the sheet is about. It fades in over the dimmed screen and is open while it is rendered; `onClose` runs on Android back and on a tap above the sheet. Show the current value as a `ListRow` that opens it, and close it on a choice. It stands above the open keyboard and scrolls what it holds when that is taller than the room left, and its one `variant="primary"` Button goes in `footer`, which stays in sight below what scrolls. A sheet of fields passes `unsaved` while it holds a draft: Android back and a tap above then keep the sheet and what was typed, and only its "Discard changes" closes it without saving. A screen that is a form asks the same with `LeaveGuard` (`src/components/LeaveGuard.tsx`). A choice that shows a sheet's own value opens a sheet on top of it, as rest does in the Set Prescription sheet.

```tsx
// Do: the value on a row, the options in the sheet it opens.
<ListRow title="Training days per week" accessibilityLabel="Training days per week: 3" trailing={value} onPress={open} />;
{
  choosing && (
    <BottomSheet title="Training days per week" onClose={close}>
      <ListRow title="4 days per week" selected={days === 4} onPress={() => choose(4)} />
    </BottomSheet>
  );
}

// Don't: a row of Chips for a choice made once.
<Chip label="4" selected={days === 4} onPress={() => choose(4)} />;
```

### ItemMenu

The ⋮ at the end of an item's row, for what is done to that item (`DESIGN.md`, Secondary actions): rename, duplicate, delete. The entries open as a `BottomSheet` titled with the item's `name`, each a `ListRow` whose accessible name ends with it ("Delete Upper A"); the destructive entry goes last, with `danger: true`. Put it beside a row, never under it.

```tsx
// Do: the row, then its menu, delete last.
<View className="flex-row items-center">
  <ListRow title={template.name} onPress={open} chevron={false} />
  <ItemMenu
    name={template.name}
    items={[
      { label: "Rename", onPress: rename },
      { label: "Delete", danger: true, onPress: remove },
    ]}
  />
</View>

// Don't: a row of Buttons under the item.
<View className="flex-row gap-2"><Button label="Rename" onPress={rename} /><Button variant="danger" label="Delete" onPress={remove} /></View>
```

### ConfirmSheet

The question before something is destroyed for good, where Undo cannot bring it back: a `BottomSheet` that says what goes with it, then the `danger` button and Keep. The button that asks stays as it is, so nothing on the screen moves. One delete asks although Undo follows it: removing an Exercise with sets logged from a live Session.

```tsx
<Button variant="danger" label="Delete Session" onPress={() => setAsking(true)} />;
{
  asking && (
    <ConfirmSheet
      title="Delete Upper A?"
      message="This also deletes its 2 Set Logs. This cannot be undone."
      confirmLabel="Delete Session"
      name="Upper A"
      onClose={() => setAsking(false)}
      onConfirm={remove}
    />
  );
}
// Don't: a question that takes the button's place, which grows the screen under the thumb.
```

### Snackbar

One line saying what just happened with the one action that takes it back, for a delete that can be undone instead of a confirmation. It goes in the screen's `footer`, above the primary action, and `useUndoableDelete` (`src/components/useUndoableDelete.tsx`) drives it: the item is hidden at once, deleted for good when Undo's time is up, another delete starts or the screen is left, and never deleted if Undo is pressed. A live Session instead deletes a Set Log at once, because the rows around it are logged against what is saved, and Undo restores it; the snackbar shows for the same time (`UNDO_MS`). Train says so too where a workout was pushed back to. Editing what stays commits nothing: the edit is made with the hidden item named (`orderKeeping` in `src/domain/superset.ts`), so Undo still brings it back.

```tsx
// Do: above the screen's primary action.
<Screen footer={<>{deletion.snackbar}<Button variant="primary" label="Add Exercise" onPress={add} /></>}>…</Screen>

// Don't: a confirmation dialog for what can be restored.
<Button variant="danger" label="Really delete?" onPress={remove} />
```

### ReorderList

Rows that are reordered by dragging their handle, instead of Move up and Move down buttons. Each item gives its `key`, a `label` for the handle's accessible name ("Reorder Bench Press") and `render`, which receives the handle to place at the start of the row. `onReorder` gets the new order of the keys on release. The handle is an adjustable control: a screen reader moves the row with its increment and decrement actions. Lists inside lists work (the slots of a Superset inside the list of blocks).

```tsx
// Do: the handle at the start of the row.
<ReorderList
  items={templates.map((t) => ({ key: t.id, label: t.name, render: (handle) => <View className="flex-row items-center">{handle}<ListRow title={t.name} /></View> }))}
  onReorder={(ids) => api.reorderWorkoutTemplates(programId, ids)}
/>

// Don't: buttons that move a row.
<Button label="Move up" name={t.name} onPress={() => up(t.id)} />
```

### EditableRow

A row of a list that is put together, inside a `ReorderList`: the handle, what the item is and its ⋮, with the two ends reaching into the screen's padding so that a photo and a name have room at 320 dp.

```tsx
<EditableRow handle={handle} menu={<ItemMenu name={t.name} items={items} />}>
  <ListRow title={t.name} chevron={false} onPress={open} />
</EditableRow>
```

### SectionHeader

The heading of a section of a screen or card, with an optional action beside it; `testID` marks the title. `variant="title"` (`text-title`) is for the title of a screen or sheet; the default is `text-heading`. `align="center"` centers the title, for a step whose content is centered, such as an onboarding question.

```tsx
// Do
<SectionHeader variant="title" title={session.title} />
<SectionHeader variant="title" align="center" title="What is your Goal Profile?" />
<SectionHeader title="Workout Templates" action={<Button label="Add" onPress={add} />} />

// Don't: a bold body Text as a heading.
<Text className="font-strong text-body">Workout Templates</Text>
```

### ChoiceRow

One answer to a question that a screen or sheet is there to ask, with what it means: the units, a Goal Profile, a Training Experience. The chosen one is filled `chosen` and ticked, so it cannot be missed. `icon` only where one honestly stands for the answer. For options told apart by a name alone, a `ListRow` with `selected` or a `Chip`.

```tsx
// Do
<ChoiceRow icon="weight-lifter" label="Strength" detail="Lift heavier" selected={goal === "Strength"} onPress={choose} />

// Don't: for a list of things to open, which are ListRows.
```

### SwitchRow

A setting that is on or off: its label and a switch, on in `tonal`, never `accent`. The whole row is the switch. `accessibilityLabel` names it when the label alone, short under its heading, says too little. `icon` stands in a tile as a `ListRow`'s does, for a switch among such rows.

```tsx
// Do
<SwitchRow label="Show Excluded Exercises" value={excluded} onValueChange={setExcluded} />

// Don't: a bare Switch beside a hand-styled Text.
<Switch value={excluded} onValueChange={setExcluded} />
```

### EmptyState

What a list or screen shows when it has nothing: what is missing and, when there is one, the action that fixes it. `quiet` makes it one muted line, for a part of a screen where nothing is missing yet, such as the past Sessions of a new user.

```tsx
// Do
<EmptyState icon="calendar-blank" title="No Programs yet" action={<Button label="New Program" onPress={create} />} />

// Don't: a blank screen, or a lone grey sentence.
<Text className="font-body text-text-muted">Nothing here.</Text>
```

### HeaderButton

An action in the navigation header, or in a bar drawn like it. It shows its label; with `icon` it shows the icon alone and the label is its accessible name, as Train's Programs and Settings and a Program's rename do. `quiet` draws the icon smaller and in `text-muted`, for what is rarely opened: the gear.

```tsx
// Do
<HeaderButton label="Programs" icon="clipboard-list-outline" onPress={openPrograms} />
<HeaderButton quiet label="Settings" icon="cog-outline" onPress={openSettings} />

// Don't: an action on this screen's content; it belongs on the screen.
<HeaderButton label="Record set" onPress={record} />
```

### HeaderMenu

The navigation header's ⋮ menu, for actions about the whole screen, such as reporting a bug. Report a bug is in the header only where a bug is met mid-task, on the live Session, and on the not-found screen, which has no way to Settings; everywhere else it is a row of Settings. Each item is a secondary Button, with an `icon` where one is known. `before` runs while the screen is still as it was, for at most 400 ms, and the menu opens after it: a bug report takes its picture there.

```tsx
// Do
<HeaderMenu before={look} items={[{ label: "Report a bug", icon: "bug-outline", onPress: report }]} />

// Don't: a screen's own actions in the header; they belong on the screen.
<HeaderMenu items={[{ label: "Record set", onPress: record }]} />
```

`MoreButton`, from the same file, is the ⋮ for one thing's actions, such as an Exercise's in a live Session; they open in a `BottomSheet`.

## Screens not yet restyled

Screens built before this guide still use raw palette classes or their own controls. They are listed in `src/theme/raw-palette-allowlist.json` and `src/theme/ui-primitives-allowlist.json`, and the temporary block at the end of `global.css` draws their classes in token colors so they work on the dark theme. A restyle removes its files from both allowlists; the ticket that empties it deletes the `global.css` block. Never add a file to the allowlist or a class to that block.
