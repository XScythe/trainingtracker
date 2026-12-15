# Style guide

How TrainingTracker is built: dark, compact, quiet. What to build, how dense and what to leave out is `DESIGN.md`; where this guide still describes larger controls than `DESIGN.md` asks for, `DESIGN.md` is the target and the restyle that closes the gap updates this guide. Every screen is built from the tokens and the primitives in `src/components/ui/` described here. It binds agents: `AGENTS.md` lists it under Read first, review judges against it, and `bun run guards` rejects raw palette colors and react-native controls a primitive replaces.

## Theme

Dark only. `app.json` sets `userInterfaceStyle: "dark"`, light status bar and navigation bar buttons, and a `bg` splash screen. There is no light theme and no `dark:` variant.

## Color

### Color tokens

The only colors Tailwind knows (`src/theme/tokens.json`). Where a prop needs a value instead of a class, import `colors` from `src/theme`.

| Token            | Value     | Use                                                           |
| ---------------- | --------- | ------------------------------------------------------------- |
| `bg`             | `#0B0D10` | Screen background                                             |
| `surface`        | `#15181D` | Cards, navigation header                                      |
| `surface-raised` | `#1E2228` | Controls on a card: secondary buttons, fields, steppers       |
| `border`         | `#2A2F37` | Dividers and outlines                                         |
| `text`           | `#F4F6F8` | Primary text; fill of a selected Chip                         |
| `text-muted`     | `#9AA3AE` | Labels, secondary text, previous performance                  |
| `text-subtle`    | `#6B7480` | Large text only (a disabled Button's label); disabled icons   |
| `accent`         | `#C6F432` | The one primary action per screen, Personal Records, progress |
| `on-accent`      | `#0B0D10` | Text and icons on `accent`                                    |
| `danger`         | `#FF5A5F` | Destructive actions and errors                                |
| `warning`        | `#FFB020` | Something needs attention, e.g. an unfinished Session         |
| `info`           | `#5AB0FF` | Neutral information                                           |

`accent` marks the one primary action per screen, Personal Records and progress. It is never decoration: not for links, selection or headings.

### Allowed text and background pairs

Every pair meets WCAG AA: 4.5:1 for body text, 3:1 for large text. `src/theme/theme.test.ts` reads this table and computes each ratio, so a new pair goes here first. "large" means `heading` size and up in the display font (`heading`, `title`, `timer`, `display`).

A disabled control gets no exception: its body text and its read-only values are `text-muted`, never `text-subtle`. `bg` on `text-muted` is a disabled, selected Chip.

`tests/ui-contrast.test.tsx` renders each state of each primitive against this table, and `src/theme/screen-contrast.test.ts` reads the classes of each state of the screens and other components, taking a background from the same file only. Neither measures the momentary dimming of a pressed control, the platform's own color for text that names none, or what a color prop draws (icons, a placeholder outside the primitives).

| Text          | Background                        | Sizes |
| ------------- | --------------------------------- | ----- |
| `text`        | `bg`, `surface`, `surface-raised` | any   |
| `text-muted`  | `bg`, `surface`, `surface-raised` | any   |
| `text-subtle` | `bg`, `surface`, `surface-raised` | large |
| `accent`      | `bg`, `surface`, `surface-raised` | any   |
| `danger`      | `bg`, `surface`, `surface-raised` | any   |
| `warning`     | `bg`, `surface`, `surface-raised` | any   |
| `info`        | `bg`, `surface`, `surface-raised` | any   |
| `on-accent`   | `accent`                          | any   |
| `bg`          | `text`, `text-muted`              | any   |

## Type

Barlow Condensed (bold, tabular figures) for numbers and titles; Inter for body text. Both come from `@expo-google-fonts` and the root layout loads them before the first screen renders (`src/theme/fonts.ts`). Pick a family by class, never with `font-bold`: Android would fake the weight.

| Class          | Family                |
| -------------- | --------------------- |
| `font-display` | Barlow Condensed Bold |
| `font-body`    | Inter Regular         |
| `font-strong`  | Inter Semi Bold       |

| Size           | dp  | Use                                      |
| -------------- | --- | ---------------------------------------- |
| `text-display` | 56  | One number that is all a screen is about |
| `text-timer`   | 40  | The Rest Timer's countdown               |
| `text-title`   | 28  | Screen titles, key numbers               |
| `text-heading` | 20  | Section and card headings                |
| `text-row`     | 17  | The numbers of a set table's row         |
| `text-body`    | 16  | Everything read                          |
| `text-caption` | 13  | Labels and metadata                      |

## Layout

- 4-point spacing grid: Tailwind's spacing scale, where `1` is 4 dp (`metro.config.js` sets a 16 dp rem).
- Cards: 12 radius (`rounded-card`) on `surface`.
- Pills are fully rounded (`rounded-full`).
- Touch targets are at least 48 dp (`TOUCH_TARGET`); what is pressed mid-set (a set's ✓, the Rest Timer's controls, the bottom action) at least 52 dp (`LARGE_TOUCH_TARGET`, `CheckButton`, `Button size="large"`). A list or set row looks 44 dp high (`ROW_HEIGHT`) inside a 48 dp press area. A touch never leaves its parent's bounds, so hit slop cannot widen a control past a cell that just fits it: a set table's cells are each as big as their press area, drawn smaller inside, and its rows touch, which leaves 8 dp between what shows.
- The primary action sits at the bottom, in thumb reach, full width: pass it as `Screen`'s `footer`. In a live Session the footer holds, from the top: the undo snackbar while there is one, the Rest Timer as one slim row (the countdown, then −15, +15 and Skip) and Finish Session. The row never wraps and only Finish Session is below it, so both stay in the bottom third of a short screen.
- A live Session draws each Exercise as a set table, not a card: a row for each set, under the columns Set, Previous, load, amount and ✓. The accent is the ✓ of the set expected next; once every prescribed set is logged, it is Finish Session.

## Feedback

A light haptic impact (`expo-haptics`) on primary actions and on whatever logs sets, such as inserting warm-ups. `CheckButton` and `Button variant="primary"` do it, and `haptic` asks it of another Button; don't call haptics from screens. No decorative animation.

## Icons

One set: `MaterialCommunityIcons` from `@expo/vector-icons`, through the primitives' `icon` props. Icons support a label; they don't replace it. The exceptions are the ⋮ (`MoreButton`, `HeaderMenu`), Android's own sign for more actions, and a set row's ✓.

## Charts

victory-native charts, in token colors from `colors`: the smoothed or derived series is a line in `info` (while it has a single point, a ring in `info` around that day's dot), the raw measurements are dots in `text-muted` (a series charted alone marks its own points with dots in `info`), grid lines are `border` and axis labels `text-muted` in Inter at caption size. Sit a chart in a `Card` with a caption saying what the dots and the line (or ring) are. The canvas says nothing to a screen reader, so the box around it is `accessible` and describes what is charted. `src/components/WeightChart.tsx` and `src/components/OneRepMaxChart.tsx` are the examples.

## Primitives

All in `src/components/ui/`. Screens compose them; a screen that needs something they cannot do changes the primitive and this guide, rather than styling its own copy.

### Screen

The root of every screen: `bg` background, 16 dp padding, scrolls, keeps taps working while the keyboard is open, and pins `footer` to the bottom. Android draws the keyboard over the app without resizing it, so the screen ends above the open keyboard: the footer stays in reach, and what scrolls can be scrolled above it. Pass `scroll={false}` when the content scrolls itself (a `FlatList`) and `topInset` when there is no navigation header.

```tsx
// Do: the primary action in the footer.
<Screen footer={<Button variant="primary" label="Start Session" onPress={start} />}>…</Screen>

// Don't: a hand-made page, with the action somewhere in the middle.
<ScrollView className="flex-1 bg-bg">…<Button label="Start Session" onPress={start} />…</ScrollView>
```

### Card

Groups what belongs together on `surface`, with the 12 radius.

```tsx
// Do: one card per thing.
<Card><SectionHeader title="Next Up" /><Text className="font-body text-body text-text">Upper A</Text></Card>

// Don't: cards inside cards, or a card around the whole screen.
<Card><Card>…</Card></Card>
```

### Button

An action with a visible label. `variant="primary"` (the default is `secondary`) is the one `accent` action of a screen and gives the haptic; `secondary` for the rest; `danger` for what destroys data. `name` completes the accessible name, e.g. "Discard Upper A"; `accessibilityLabel` replaces it, e.g. "Add 15 seconds" for "+15 s". `size="large"` is 52 dp, for what is pressed mid-set; its label stays on one line, shrinking to fit, and grows with the system's text size only as far as the 52 dp holds. `haptic` is for a secondary action that logs sets (see Feedback). For navigation, `role="link"` inside a `Link asChild`, which gives it the press.

```tsx
// Do
<Button variant="primary" label="Record set" name={exercise.name} onPress={record} />
<Button variant="danger" label="Discard Session" name={title} onPress={discard} />

// Don't: two primary actions competing, or a Pressable styled by hand.
<Button variant="primary" label="Save" onPress={save} /><Button variant="primary" label="Cancel" onPress={cancel} />
```

### NumberDisplay

A number to be read at a glance, in the display font with tabular figures, with its label and unit. `size="display"` (default) for the one number of a screen, `size="title"` for summaries, `size="row"` for a number in a set table's row (a 44 dp box in a 48 dp press area; the column says what it is, so `label` is only its accessible name, and `muted` dims a logged set's); `highlight` paints it `accent` for a Personal Record or progress. Leave `label` out when the row or column around the number says what it is, on screen and to a screen reader, as a `ListRow`'s `trailing` or a column of figures does; `align="end"` (default `center`) right-aligns it in a column. A unit that does not fit beside its number wraps below it. With `onChangeText` the number is typed straight into, as a set's load and reps are (`onBlur` says the field was left); `label` (with its unit) and `name` make its accessible name, e.g. "Reps Bench Press". Use `NumberField` instead where steppers help.

```tsx
// Do
<NumberDisplay label="Load" value="100" unit="kg" />
<NumberDisplay label="Reps" name={exercise.name} value={reps} onChangeText={setReps} />
<ListRow title="This week" trailing={<NumberDisplay value="750" unit="kg" size="title" />} />

// Don't: highlight an ordinary number, or set a number in body text.
<NumberDisplay label="Load" value="100" highlight />
```

### CheckButton

The ✓ of a set row: `state="next"` for the set expected next (`accent`), `open` for any other still to log, `logged` once saved (filled, and only a long press does anything). A light haptic on press, a 44 dp box with a 52 dp press area.

```tsx
// Do
<CheckButton state="next" accessibilityLabel="Log set 1 Bench Press" onPress={log} />

// Don't: a second accent ✓ on the same screen.
```

### CellButton

One short cell of a set table, such as the set column or the previous set: a button 48 dp high and as wide as its column with `onPress` or `onLongPress`, plain text without. `muted` for what is not typed this time.

```tsx
// Do
<CellButton muted text="60 × 8" accessibilityLabel="Previous set 1 Bench Press: 60 kg × 8 reps" onPress={copy} />
```

### BottomSheet

What opens from the bottom for the choices of one thing: a set's Set Type, RIR and note, or an Exercise's actions. It stands above the keyboard; the back button and a tap above it close it. Mount it only while open. `SheetItem` is one action as a plain row, `destructive` ones last.

```tsx
// Do
<BottomSheet title="Bench Press" onClose={close}>
  <SheetItem label="Swap" name="Bench Press" onPress={swap} />
</BottomSheet>

// Don't: a row of buttons or chips on the screen for what is used now and then.
```

### ReorderList

A list put in order by dragging: each row has a handle with a 52 dp press area; the row follows the finger and the others make room. To a screen reader the handle offers Move up and Move down. It goes in a `BottomSheet` opened from a ⋮ (Reorder), never as step buttons on the screen or in the menu.

```tsx
// Do
<ReorderList items={exercises.map((e) => ({ key: e.id, label: e.name }))} onMove={(id, to) => moveTo(id, to)} />

// Don't: Move up and Move down buttons.
<SheetItem label="Move up" name={name} onPress={up} />
```

### Snackbar

Says what was just done and offers to undo it, then goes by itself, above the bottom action. Use it instead of a confirm dialog for what can be restored.

```tsx
// Do
<Snackbar key={deleted.id} message="Set deleted" actionLabel="Undo" name="delete set" onAction={restore} onDismiss={forget} />

// Don't: "Are you sure?" before deleting one set.
```

### TextField

A labelled single-line or multi-line text input. The label is its accessible name; `error` shows below it. Takes `TextInput`'s props.

```tsx
// Do
<TextField label="Program name" value={name} onChangeText={setName} error={problem} />

// Don't: a placeholder as the only label.
<TextInput placeholder="Program name" />
```

### NumberField

A number with − and + steppers, for load, reps and other bounded values. `value` is the field's text (`""` when empty) and `onChange` gives it back as typed: typing is never clamped or rounded, so the screen reads it (`typedNumber` in `src/domain/units.ts`) and judges what is shown. `min`…`max` bounds what the steppers write, and `integer` keeps that whole, for values such as reps; the steppers are off while the text is not a number. Pass `autoFocus` on a screen whose one job is this number, and `onSubmit` to act on the keyboard's done key. On Android the field selects its text on focus only once, so a relayout while typing never replaces what is typed.

```tsx
// Do: the step the Gym Profile can actually load.
<NumberField label="Load (kg)" value={load} onChange={setLoad} min={0} max={500} step={2.5} />

// Don't: a TextField with a numeric keyboard for a number.
<TextField label="Reps" keyboardType="number-pad" value={reps} onChangeText={setReps} />
```

### ListRow

One item of a list: title, optional subtitle, icon and trailing content. With `onPress` the whole row is the button; with `role="link"` inside a `Link asChild` it is the link. `accessibilityLabel` replaces the accessible name, e.g. "Swap to Hack Squat". With `selected` the row is one of several to choose between (a radio button, marked in `text`, never `accent`, with no chevron): for options too long or too detailed for a `Chip`, such as suggested Exercises.

```tsx
// Do
<ListRow icon="dumbbell" title="Back Squat" subtitle="Barbell · Quadriceps" onPress={open} />

// Do: one of several to choose between.
<ListRow title="Hammer Curls" subtitle="99% match · Biceps" selected={chosen === id} onPress={() => choose(id)} />

// Don't: a small "Open" link inside a row that does nothing itself.
<ListRow title="Back Squat" trailing={<Button label="Open" onPress={open} />} />
```

### Chip

A pill for choosing: `role="radio"` (default) for one of several, `role="checkbox"` for filters. Selected is filled with `text`, never `accent`; disabled, the selected fill and the unselected label are `text-muted`. `accessibilityLabel` replaces the accessible name when the group gives it its meaning, e.g. "Equipment barbell".

```tsx
// Do
{
  SET_TYPES.map((type) => <Chip key={type} label={type} selected={type === setType} onPress={() => setSetType(type)} />);
}

// Don't: a Chip as an action.
<Chip label="Delete" selected={false} onPress={remove} />;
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

### SwitchRow

A setting that is on or off: its label and a switch, on in `text-muted`, never `accent`. The whole row is the switch, at least 48 dp high. `accessibilityLabel` names it when the label says more.

```tsx
// Do
<SwitchRow label="Show Excluded Exercises" value={excluded} onValueChange={setExcluded} />

// Don't: a bare Switch beside a hand-styled Text.
<Switch value={excluded} onValueChange={setExcluded} />
```

### EmptyState

What a list or screen shows when it has nothing: what is missing and, when there is one, the action that fixes it.

```tsx
// Do
<EmptyState icon="calendar-blank" title="No Programs yet" action={<Button label="New Program" onPress={create} />} />

// Don't: a blank screen, or a lone grey sentence.
<Text className="font-body text-text-muted">Nothing here.</Text>
```

### HeaderMenu

The navigation header's ⋮ menu, for actions that belong to no one screen's content, such as reporting a bug. The root layout gives it to every screen as `headerRight`; each item is a secondary Button.

```tsx
// Do: one menu, from the root layout.
<HeaderMenu items={[{ label: "Report a bug", onPress: report }]} />

// Don't: a screen's own actions in the header; they belong on the screen.
<HeaderMenu items={[{ label: "Record set", onPress: record }]} />
```

`MoreButton`, from the same file, is the ⋮ for one thing's actions, such as an Exercise's in a live Session; they open in a `BottomSheet`.

## Screens not yet restyled

Screens built before this guide still use raw palette classes or their own controls. They are listed in `src/theme/raw-palette-allowlist.json` and `src/theme/ui-primitives-allowlist.json`, and the temporary block at the end of `global.css` draws their classes in token colors so they work on the dark theme. A restyle removes its files from both allowlists; the ticket that empties it deletes the `global.css` block. Never add a file to the allowlist or a class to that block.
