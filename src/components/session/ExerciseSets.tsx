import { useEffect, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import type { NewPersonalRecord } from "../../domain/personal-records";
import { durationText } from "../../domain/duration";
import type { SetPrescription } from "../../domain/set-prescription";
import { distanceUnitFor, formatDistanceAmount, km, type Kg, type WeightUnit } from "../../domain/units";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { setLogText } from "../SetLogForm";
import { prescriptionSummary } from "../SetPrescriptionForm";
import { ExerciseThumb } from "../ExercisePhoto";
import { exerciseNameOf } from "../sessionFormat";
import { colors } from "../../theme";
import { MoreButton } from "../ui/HeaderMenu";
import { Icon, type IconName } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { RoundButton } from "../ui/RoundButton";
import { ExerciseMenu, type PlanChanges } from "./ExerciseMenu";
import type { ExerciseSetsRead, LiveSession, LoggedRow, OpenRow } from "./liveSessionModule";
import { LiveDot } from "./SetClock";
import { SetSheet } from "./SetSheet";
import { LoggedSetRow, OpenSetRow, SetTableHeading, type FocusField } from "./SetTable";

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

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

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
  live,
  sets,
  records,
  unit,
  bodyWeightKg,
  showRest,
  current,
  open: shown,
  onToggle,
  onPlay,
  focus,
  onFocused,
  onField,
  onLog,
  onUndoable,
  onResume,
  changes,
  onRemove,
}: {
  live: LiveSession;
  /** The Exercise and its sets as they read. */
  sets: ExerciseSetsRead;
  /** The Personal Records this Session's sets of the Exercise set, by Set Log. */
  records: ReadonlyMap<string, readonly NewPersonalRecord[]>;
  unit: WeightUnit;
  /** The body weight on the Session's day; null before the first Weigh-in. */
  bodyWeightKg: Kg | null;
  showRest: boolean;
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
  onLog: (row: OpenRow) => void;
  /** Says what was done to a logged set, while it can be taken back. */
  onUndoable: (message: string, undo: () => void) => void;
  /** Goes back to the player, which has the Exercise on show; null for one it has not. */
  onResume: (() => void) | null;
  /** Swap, skip and move, for an unfinished Session; null when the plan can no longer change. */
  changes: PlanChanges | null;
  /** Takes the Exercise out of the Session; null once the plan can no longer change. */
  onRemove: (() => void) | null;
}) {
  const { exercise, rows } = sets;
  const name = exerciseNameOf(exercise);
  const { details, performances } = live.past(exercise);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const logged = rows.filter((row): row is LoggedRow => row.kind === "logged");
  const open = rows.filter((row): row is OpenRow => row.kind === "open");

  // Where the table shows each Set Log is where it stays: kept whenever a row is logged, taken away or put in.
  useEffect(() => live.keepPlaces({ rows }), [live, rows]);

  const { profile, toward, hasPlates, canWarmUp, warming, warmUps: warmUpsOf } = live.helpers(sets);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps = helper === "warm-up" ? warmUpsOf() : [];

  // A focused field gets the keyboard back on Android when the sheet's window closes, over the buttons below the table.
  const showSheet = (opened: OpenSheet) => {
    Keyboard.dismiss();
    // Opening a sheet leaves whatever field was being edited.
    live.leaveEdits();
    setSheet(opened);
  };
  const summary =
    exercise.prescription &&
    prescriptionSummary({ ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType }, unit, showRest, unit);
  const openSheet = sheet?.of === "open" ? open.find((row) => row.key === sheet.key) : undefined;
  const loggedSheet = sheet?.of === "logged" ? logged.find((row) => row.log.id === sheet.id) : undefined;
  const loggedEdit = loggedSheet && live.editOf(sets, loggedSheet.log);

  const { done, left } = live.progressOf(sets);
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
                  typed={live.editOf(sets, row.log).typed}
                  onType={(changed) => live.edit(sets, row.log, changed)}
                  onBlur={() => live.leaveEdits(row.log.id)}
                  onUnlog={() => onUndoable("Set to log again", live.unlog(row.log.id))}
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
                  onDraft={(changed) => live.type(sets, row, changed)}
                  onLog={() => onLog(row)}
                  onOptions={() => {
                    // Kept, so that the sheet stays on this row whatever it chooses.
                    live.type(sets, row, {});
                    showSheet({ of: "open", key: row.key });
                  }}
                />
              ),
            )}
          </View>
          {/* Under the numbers of the sets, as the next of them. */}
          <View className="w-12 items-center">
            <RoundButton look="plain" icon="plus" accessibilityLabel={`Add set ${name}`} onPress={() => live.addSet(sets)} />
          </View>
        </>
      )}
      {profile && hasPlates && helper === "plates" && <PlateCalculatorPanel target={toward} profile={profile} unit={unit} />}
      {canWarmUp && helper === "warm-up" && (
        <WarmUpPanel
          target={toward}
          sets={warmUps}
          unit={unit}
          name={name}
          underWay={warming}
          onAdd={() => {
            live.warmUp(sets, warmUps);
            setHelper(null);
          }}
          onSkip={() => {
            live.skipWarmUps(sets);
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
          onRemove={onRemove}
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
          performances={performances}
          onChange={(changed) => live.type(sets, openSheet, changed)}
          remove={openSheet.removable ? { label: "Remove set", onPress: () => live.removeSet(sets, openSheet) } : null}
          onClose={() => setSheet(null)}
        />
      )}
      {loggedSheet && loggedEdit && (
        <SetSheet
          exercise={exercise}
          number={loggedSheet.number}
          label={loggedSheet.label}
          {...loggedEdit.draft}
          note={loggedEdit.typed.note ?? loggedSheet.log.note ?? ""}
          load={{ kg: loggedSheet.log.loadKg, bodyWeightKg, unit }}
          performances={performances}
          problems={Object.keys(loggedEdit.typed).length > 0 ? loggedEdit.problems : undefined}
          onChange={(changed) => live.edit(sets, loggedSheet.log, changed, { now: currentTime() })}
          remove={{
            label: "Delete set",
            onPress: () => onUndoable("Set deleted", live.deleteSet(sets, loggedSheet.log.id)),
          }}
          onClose={() => {
            live.leaveEdits(loggedSheet.log.id);
            setSheet(null);
          }}
        />
      )}
    </View>
  );
}

/**
 * An Exercise skipped or swapped away: one quiet line at the end of the plan, that shows the sets already recorded on it when it is
 * pressed. A skipped one can be brought back, or removed from its ⋮.
 */
export function NotPerformedExercise({
  exercise,
  unit,
  onBringBack,
  onRemove,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  /** Null where that cannot be done. */
  onBringBack: (() => void) | null;
  /** Null where that cannot be done. */
  onRemove: (() => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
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
        {onRemove && <MoreButton accessibilityLabel={`Options ${name}`} onPress={() => setMenu(true)} />}
      </View>
      {menu && (
        <ExerciseMenu
          name={name}
          onDemo={null}
          onPlates={null}
          onWarmUp={null}
          changes={null}
          onRemove={onRemove}
          onClose={() => setMenu(false)}
        />
      )}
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
