import { useEffect, useEffectEvent, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import type { Exercise } from "../../data/api";
import type { SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import { helperTarget } from "../../domain/helper-target";
import type { NewPersonalRecord } from "../../domain/personal-records";
import { platesApply } from "../../domain/plates";
import { durationText } from "../../domain/duration";
import type { SetPrescription } from "../../domain/set-prescription";
import { distanceUnitFor, formatDistanceAmount, km, type Kg, type WeightUnit } from "../../domain/units";
import { isHardSet } from "../../domain/progression";
import { warmUpSets, warmUpsLeft } from "../../domain/warm-up";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { editedSetLog, setLogText, type SetDraft } from "../SetLogForm";
import { prescriptionSummary } from "../SetPrescriptionForm";
import { ExerciseThumb } from "../ExercisePhoto";
import { exerciseNameOf } from "../sessionFormat";
import { colors } from "../../theme";
import { MoreButton } from "../ui/HeaderMenu";
import { Icon, type IconName } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import type { Past } from "./sessionStore";
import { ExerciseMenu, type PlanChanges } from "./ExerciseMenu";
import { hardSetsOf } from "./sessionSteps";
import { LiveDot } from "./SetClock";
import { SetSheet } from "./SetSheet";
import { LoggedSetRow, OpenSetRow, SetTableHeading, type FocusField } from "./SetTable";
import {
  addRow,
  addWarmUps,
  hasWarmUpToDo,
  movedSets,
  setRows,
  setsExpected,
  typeInto,
  type ExerciseDraft,
  type LoggedRow,
  type OpenRow,
  type RowDraft,
  warmUpsToDo,
  withoutWarmUps,
} from "./setRows";

/** Why an Exercise of the Session is no longer to do, with its sign. */
const NOT_PERFORMED = {
  skipped: { text: "Skipped", icon: "skip-forward-outline" },
  swapped: { text: "Swapped out", icon: "swap-horizontal" },
} as const;

/** How many of its sets are done, as a mark for each: full, or still to come. */
function SetMarks({ done, left }: { done: number; left: number }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-row gap-1">
      {Array.from({ length: done + left }, (_, i) => (
        <View key={i} className={`h-1.5 max-w-5 flex-1 rounded-full ${i < done ? "bg-accent" : "bg-surface-raised"}`} />
      ))}
    </View>
  );
}

/** What each of its sets is to be, in signs: the range to reach, and the rest after it. */
function PlanFigures({ min, max, measure, restSeconds, unit, showRest }: SetPrescription & { unit: WeightUnit; showRest: boolean }) {
  const ends = [min, max].map((end) => (measure === "km" ? formatDistanceAmount(km(end), unit) : String(end)));
  const figure = (icon: IconName, text: string) => (
    <View className="flex-row items-center gap-1">
      <Icon name={icon} size={14} color={colors["text-muted"]} />
      <Text style={{ fontVariant: ["tabular-nums"] }} className="font-body text-caption text-text-muted">
        {text}
      </Text>
    </View>
  );
  return (
    // The Exercise's button says it in words.
    <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-1 flex-row gap-3">
      {figure("bullseye-arrow", ends.join("–") + { reps: "", seconds: " s", km: ` ${distanceUnitFor(unit)}` }[measure])}
      {showRest && figure("timer-outline", durationText(restSeconds))}
    </View>
  );
}

/** A ✓ asking the next set to take the focus, and whether the keyboard was up for it. */
export interface FocusRequest {
  keyboard: boolean;
}

/** Which sheet is open over the screen: the Exercise's actions, or one set's choices. */
type OpenSheet = { of: "exercise" } | { of: "logged"; id: string } | { of: "open"; key: number } | null;

/**
 * One Exercise of the Session as a set table: its Set Logs, then the sets still to log, each typed and logged in its own
 * row. A set's Set Type, RIR, side and note are in the sheet its set column opens. The Exercise's ⋮ holds its helpers, which
 * open below the table (the demo over it), and the changes to the plan.
 * The rows and what is typed into them are the Session's, kept by Session Exercise, so skipping or moving another Exercise,
 * which can take this one out of a Superset or into a different place on the screen, never clears them.
 * Plates are offered for an Exercise loaded on a bar the Gym Profile has, and warm-ups for an external-weight Exercise before
 * its first Hard Set; a unilateral Exercise's are done on each side, so each step is a row for the left and one for the right.
 */
export function ExerciseSets({
  exercise,
  details,
  history,
  records,
  profile,
  unit,
  bodyWeightKg,
  showRest,
  draft,
  onDraft,
  current,
  open: shown,
  onToggle,
  onPlay,
  focus,
  onFocused,
  onField,
  onLog,
  onUpdate,
  onHold,
  onCommit,
  onPlace,
  onDelete,
  onUnlog,
  onRemove,
  onResume,
  changes,
}: {
  exercise: SessionExercise;
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  history: Past;
  /** The Personal Records this Session's sets of the Exercise set, by Set Log. */
  records: ReadonlyMap<string, readonly NewPersonalRecord[]>;
  /** The active Gym Profile; null when none is active. */
  profile: GymProfile | null;
  unit: WeightUnit;
  /** The body weight on the Session's day; null before the first Weigh-in. */
  bodyWeightKg: Kg | null;
  showRest: boolean;
  draft: ExerciseDraft;
  onDraft: (draft: ExerciseDraft) => void;
  /** Whether the next set of the Session is expected on this Exercise. */
  current: boolean;
  /** Whether its sets are shown, not only its name and how far it is. */
  open: boolean;
  onToggle: () => void;
  /** Makes it the Exercise to do next. */
  onPlay: () => void;
  /** The focus asked of this Exercise's next set, until it has been taken. */
  focus: FocusRequest | null;
  onFocused: () => void;
  /** The field that takes the focus of the open row with the `key`; null when the row goes. */
  onField: (key: number, field: FocusField | null) => void;
  /** Logs an open row of the table, which then is that Set Log. */
  onLog: (table: ExerciseDraft, row: OpenRow) => void;
  onUpdate: (setLogId: string, entry: SetLogEntry) => void;
  /** What a field of a Set Log now reads, to be saved once the edit is completed; null while it cannot be saved. */
  onHold: (setLogId: string, entry: SetLogEntry | null) => void;
  /** Saves what is held: an edit has been completed. */
  onCommit: () => void;
  /** Keeps where Set Logs now stand in the table. */
  onPlace: (places: { id: string; place: number }[]) => void;
  onDelete: (setLogId: string) => void;
  /** Takes the ✓ of a Set Log back: its row is to log again. */
  onUnlog: (setLogId: string) => void;
  /** Takes a set still to log away. */
  onRemove: (table: ExerciseDraft, row: OpenRow) => void;
  /** Goes back to the player, which has the Exercise on show; null for one it has not. */
  onResume: (() => void) | null;
  /** Swap, skip and move, for an unfinished Session; null when the plan can no longer change. */
  changes: PlanChanges | null;
}) {
  const name = exerciseNameOf(exercise);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  // What has been typed over a Set Log and not yet left, by Set Log. A field is saved once it is left, if what it then
  // reads can be; a choice made in the set's sheet is saved as it is made.
  const [edits, setEdits] = useState<Record<string, Partial<SetDraft> & { note?: string }>>({});
  const editOf = (log: SessionExercise["setLogs"][number], typed: Partial<SetDraft> & { note?: string }) =>
    editedSetLog({
      name,
      loadType: exercise.loadType,
      unit,
      unilateral: exercise.unilateral,
      initial: log,
      typed,
    });
  // The next set repeats what a Set Log being edited will hold.
  const typedLogs = exercise.setLogs.map((log) => {
    const typed = edits[log.id];
    if (!typed) return log;
    const { entry, problems } = editOf(log, typed);
    return problems.length === 0 ? { ...log, ...entry } : log;
  });
  const { table, rows } = setRows(exercise, history, draft, unit, typedLogs);
  const logged = rows.filter((row): row is LoggedRow => row.kind === "logged");
  const open = rows.filter((row): row is OpenRow => row.kind === "open");

  /** Takes `changed` over the Set Log, and returns the Set Log it then stands for; null while it cannot be saved. */
  const edit = (log: SessionExercise["setLogs"][number], changed: Partial<SetDraft> & { note?: string }) => {
    const typed = { ...edits[log.id], ...changed };
    setEdits({ ...edits, [log.id]: typed });
    const { entry, problems } = editOf(log, typed);
    // The rows as they read now are kept before the Set Log changes, so that none moves with it.
    onDraft(table);
    if (problems.length > 0) return null;
    return typed.note === undefined ? entry : { ...entry, note: typed.note };
  };
  const chooseLogged = (log: SessionExercise["setLogs"][number], changed: Partial<SetDraft> & { note?: string }) => {
    const entry = edit(log, changed);
    if (entry) onUpdate(log.id, entry);
  };
  const leave = (id: string) => setEdits((all) => Object.fromEntries(Object.entries(all).filter(([other]) => other !== id)));

  // Where the table shows each Set Log is where it stays: kept whenever a row is logged, taken away or put in.
  const moved = movedSets(rows);
  const movedKey = moved.map(({ id, place }) => `${id}:${place}`).join();
  const keepPlaces = useEffectEvent(() => onPlace(moved));
  useEffect(() => {
    if (movedKey) keepPlaces();
  }, [movedKey]);

  const draftRow = (key: number, changed: RowDraft) => onDraft(typeInto(table, key, changed));

  // Plates need a bar the Gym Profile has; warm-ups an external-weight Exercise, offered until its first Hard Set.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && exercise.loadType === "external" && !exercise.setLogs.some(isHardSet);
  const warming = hasWarmUpToDo(table);
  // The helpers work toward the load of the next set, as its field reads; while it is blank, the Set Prescription's target.
  const next = open[0] ?? setRows(exercise, history, addRow(table, exercise), unit).rows.findLast((row) => row.kind === "open");
  const target = helperTarget(next?.load ?? "", unit, exercise.prescription?.loadKg ?? null);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps =
    helper !== "warm-up" || !profile || !details
      ? []
      : warming
        ? warmUpsToDo(rows)
        : target.kind === "load"
          ? warmUpsLeft(warmUpSets(profile, details, target, unit), exercise.setLogs)
          : [];

  // A focused field gets the keyboard back on Android when the sheet's window closes, over the buttons below the table.
  const showSheet = (opened: OpenSheet) => {
    Keyboard.dismiss();
    // Opening a sheet leaves whatever field was being edited.
    onCommit();
    setEdits({});
    setSheet(opened);
  };
  const summary =
    exercise.prescription &&
    prescriptionSummary({ ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType }, unit, showRest, unit);
  const openSheet = sheet?.of === "open" ? open.find((row) => row.key === sheet.key) : undefined;
  const loggedSheet = sheet?.of === "logged" ? logged.find((row) => row.log.id === sheet.id) : undefined;

  const { done, left } = hardSetsOf(exercise, rows, setsExpected(exercise, history, table));
  // An Exercise nobody planned has no number of sets to reach.
  const progress = left === 0 && !exercise.prescription ? `${done} ${done === 1 ? "set" : "sets"}` : `${done} of ${done + left} sets`;

  return (
    <View className="gap-1">
      <View testID={current ? "current-exercise" : undefined} className="flex-row items-center">
        <PressArea
          accessibilityLabel={onResume ? `Back to ${name}` : `${shown ? "Hide" : "Show"} sets ${name}`}
          accessibilityHint={[current && "Now", progress, summary].filter(Boolean).join(", ")}
          {...(!onResume && { expanded: shown })}
          onPress={onResume ?? onToggle}
          className="flex-1 flex-row items-center gap-3"
        >
          <ExerciseThumb exerciseId={exercise.exerciseId} size="small" />
          <View className="flex-1 gap-0.5">
            <Text testID="session-exercise-name" accessibilityRole="header" numberOfLines={2} className="font-strong text-body text-text">
              {name}
            </Text>
            <View className="flex-row items-center gap-2">
              {current && <LiveDot />}
              {done + left > 0 && (
                <Text
                  testID="session-exercise-summary"
                  accessibilityLabel={progress}
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="font-strong text-caption text-text"
                >
                  {left === 0 && !exercise.prescription ? done : `${done}/${done + left}`}
                </Text>
              )}
              {shown && exercise.prescription ? (
                <PlanFigures {...exercise.prescription} unit={unit} showRest={showRest} />
              ) : (
                <View className="flex-1">
                  <SetMarks done={done} left={left} />
                </View>
              )}
            </View>
          </View>
          {onResume && <Icon name="arrow-expand" size={20} color={colors["text-muted"]} />}
        </PressArea>
        {changes && !current && open.length > 0 && <RoundButton icon="play" accessibilityLabel={`Do ${name} now`} onPress={onPlay} />}
        <MoreButton accessibilityLabel={`Options ${name}`} onPress={() => showSheet({ of: "exercise" })} />
      </View>
      {shown && (
        <>
          {/* The rows touch: each draws 4 dp inside its press area, which leaves 8 dp between what shows. */}
          <View>
            <SetTableHeading exercise={exercise} unit={unit} past={rows.some(({ previous }) => previous !== undefined)} />
            {rows.map((row) =>
              row.kind === "logged" ? (
                <LoggedSetRow
                  key={row.log.id}
                  row={row}
                  exercise={exercise}
                  unit={unit}
                  bodyWeightKg={bodyWeightKg}
                  records={records.get(row.log.id) ?? []}
                  typed={edits[row.log.id] ?? {}}
                  onType={(changed) => onHold(row.log.id, edit(row.log, changed))}
                  onBlur={() => {
                    onCommit();
                    leave(row.log.id);
                  }}
                  onUnlog={() => {
                    setEdits({});
                    onUnlog(row.log.id);
                  }}
                  onOptions={() => showSheet({ of: "logged", id: row.log.id })}
                />
              ) : (
                <OpenSetRow
                  key={row.key}
                  row={row}
                  exercise={exercise}
                  unit={unit}
                  current={current && row === open[0]}
                  focus={row === open[0] ? focus : null}
                  onFocused={onFocused}
                  onField={(field) => onField(row.key, field)}
                  onDraft={(changed) => draftRow(row.key, changed)}
                  onLog={() => onLog(table, row)}
                  onOptions={() => {
                    // Kept, so that the sheet stays on this row whatever it chooses.
                    onDraft(table);
                    showSheet({ of: "open", key: row.key });
                  }}
                />
              ),
            )}
          </View>
          {/* Under the numbers of the sets, as the next of them. */}
          <View className="w-12 items-center">
            <RoundButton look="plain" icon="plus" accessibilityLabel={`Add set ${name}`} onPress={() => onDraft(addRow(table, exercise))} />
          </View>
        </>
      )}
      {profile && hasPlates && helper === "plates" && <PlateCalculatorPanel target={target} profile={profile} unit={unit} />}
      {canWarmUp && helper === "warm-up" && (
        <WarmUpPanel
          target={target}
          sets={warmUps}
          unit={unit}
          name={name}
          underWay={warming}
          onAdd={() => {
            onDraft(addWarmUps(table, exercise, warmUps));
            setHelper(null);
          }}
          onSkip={() => {
            onDraft(withoutWarmUps(table));
            setHelper(null);
          }}
        />
      )}
      {details && <DemoSheet exercise={details} visible={demoOpen} onClose={() => setDemoOpen(false)} />}
      {sheet?.of === "exercise" && (
        <ExerciseMenu
          name={name}
          onDemo={details && (() => setDemoOpen(true))}
          onPlates={hasPlates ? () => setHelper(helper === "plates" ? null : "plates") : null}
          onWarmUp={canWarmUp ? () => setHelper(helper === "warm-up" ? null : "warm-up") : null}
          changes={changes}
          onClose={() => setSheet(null)}
        />
      )}
      {openSheet && (
        <SetSheet
          exercise={exercise}
          number={openSheet.number}
          label={openSheet.label}
          setType={openSheet.setType}
          side={openSheet.side}
          rir={openSheet.rir}
          note={openSheet.note}
          load={{ kg: openSheet.entry.loadKg, bodyWeightKg, unit }}
          performances={history.performances}
          onChange={(changed) => draftRow(openSheet.key, changed)}
          remove={openSheet.removable ? { label: "Remove set", onPress: () => onRemove(table, openSheet) } : null}
          onClose={() => setSheet(null)}
        />
      )}
      {loggedSheet && (
        <SetSheet
          exercise={exercise}
          number={loggedSheet.number}
          label={loggedSheet.label}
          {...editOf(loggedSheet.log, edits[loggedSheet.log.id] ?? {}).draft}
          note={edits[loggedSheet.log.id]?.note ?? loggedSheet.log.note ?? ""}
          load={{ kg: loggedSheet.log.loadKg, bodyWeightKg, unit }}
          performances={history.performances}
          problems={edits[loggedSheet.log.id] && editOf(loggedSheet.log, edits[loggedSheet.log.id]!).problems}
          onChange={(changed) => chooseLogged(loggedSheet.log, changed)}
          remove={{
            label: "Delete set",
            onPress: () => {
              onDraft(table);
              onDelete(loggedSheet.log.id);
            },
          }}
          onClose={() => {
            leave(loggedSheet.log.id);
            setSheet(null);
          }}
        />
      )}
    </View>
  );
}

/**
 * An Exercise skipped or swapped away: one quiet line at the end of the plan, that shows the sets already recorded on it when it is
 * pressed. A skipped one can be brought back.
 */
export function NotPerformedExercise({
  exercise,
  unit,
  onBringBack,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  /** Null where that cannot be done. */
  onBringBack: (() => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const name = exerciseNameOf(exercise);
  const { setLogs } = exercise;
  const { text, icon } = NOT_PERFORMED[exercise.status as keyof typeof NOT_PERFORMED];
  const hasSets = setLogs.length > 0;
  // One gone on from after some of its sets was done, as far as it went.
  const partly = hasSets && exercise.status === "skipped";
  return (
    <View testID="not-performed" className="gap-1">
      <View className="flex-row items-center gap-3">
        <PressArea
          accessibilityLabel={hasSets ? `${open ? "Hide" : "Show"} sets ${name}` : `${name}, ${text}`}
          onPress={hasSets ? () => setOpen(!open) : undefined}
          {...(hasSets && { expanded: open })}
          className="flex-1 flex-row items-center gap-3"
        >
          <View className={partly ? "" : "opacity-50"}>
            <ExerciseThumb exerciseId={exercise.exerciseId} size="small" />
          </View>
          <View className="flex-1">
            <Text
              testID="not-performed-name"
              numberOfLines={1}
              className={`font-body text-body ${partly ? "text-text" : "text-text-muted line-through"}`}
            >
              {name}
            </Text>
            <View className="flex-row items-center gap-1">
              <Icon name={partly ? "check" : icon} size={16} color={colors[partly ? "accent" : "text-muted"]} />
              <Text className="font-body text-caption text-text-muted">
                {[!partly && text, hasSets && `${setLogs.length} ${setLogs.length === 1 ? "set" : "sets"}`].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </View>
        </PressArea>
        {onBringBack && <RoundButton look="plain" icon="undo-variant" accessibilityLabel={`Bring back ${name}`} onPress={onBringBack} />}
      </View>
      {open &&
        setLogs.map((log, i) => (
          <View key={log.id} className="flex-row flex-wrap items-baseline gap-x-3">
            <Text testID="not-performed-set-log" className="font-body text-body text-text">
              {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
            </Text>
          </View>
        ))}
    </View>
  );
}
