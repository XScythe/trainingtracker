import { useState } from "react";
import { Text, View } from "react-native";
import type { Exercise } from "../../data/api";
import type { SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import { helperTarget } from "../../domain/helper-target";
import { platesApply } from "../../domain/plates";
import { SIDES } from "../../domain/set-log";
import type { WeightUnit } from "../../domain/units";
import { warmUpSets } from "../../domain/warm-up";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { editedSetLog, setLogText, type SetDraft } from "../SetLogForm";
import { prescriptionSummary } from "../SetPrescriptionForm";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet, SheetItem } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { MoreButton } from "../ui/HeaderMenu";
import { SectionHeader } from "../ui/SectionHeader";
import { SetSheet } from "./SetSheet";
import { EffectiveLoad, LoggedSetRow, OpenSetRow, SetTableHeading } from "./SetTable";
import { setRows, type ExerciseDraft, type ExerciseHistory, type OpenRow, type RowDraft } from "./setRows";

const NOT_PERFORMED_LABEL = { skipped: "Skipped", swapped: "Swapped out" } as const;

/** A move by one place up or down: the new order of the active Exercises, or null at an end. */
type Move = (by: -1 | 1) => string[] | null;

/** What can still be changed of an unfinished Session's plan. */
export interface PlanChanges {
  onSwap: () => void;
  onSkip: () => void;
  moveTo: Move;
  /** The Superset the Exercise is in, moved as one; null outside one. */
  superset: { name: string; moveTo: Move } | null;
  onMove: (orderedIds: string[]) => void;
}

/** Which sheet is open over the screen: the Exercise's actions, or one set's choices. */
type OpenSheet = { of: "exercise" } | { of: "logged"; id: string } | { of: "open"; openIndex: number } | null;

/**
 * One Exercise of the Session as a set table: its Set Logs, then the sets still to log, each typed and logged in its own
 * row. A set's Set Type, RIR, side and note are in the sheet its set column opens. The Exercise's ⋮ holds its helpers, which
 * open below the table (the demo over it), and the changes to the plan.
 * What is typed for the open rows is the Session's, kept by Session Exercise, so skipping or moving another Exercise, which
 * can take this one out of a Superset or into a different place on the screen, never clears it.
 * Plates are offered for an Exercise loaded on a bar the Gym Profile has, and warm-ups for an external-weight Exercise before
 * its first set; a unilateral Exercise's are done on each side, so each step is inserted as a left and a right Set Log.
 */
export function ExerciseSets({
  exercise,
  details,
  history,
  profile,
  unit,
  bodyWeightKg,
  showRest,
  draft,
  onDraft,
  current,
  focus,
  onRecord,
  onLog,
  onUpdate,
  onDelete,
  changes,
}: {
  exercise: SessionExercise;
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  history: ExerciseHistory;
  /** The active Gym Profile; null when none is active. */
  profile: GymProfile | null;
  unit: WeightUnit;
  /** The body weight on the Session's day; null before the first Weigh-in. */
  bodyWeightKg: number | null;
  showRest: boolean;
  draft: ExerciseDraft;
  onDraft: (draft: ExerciseDraft) => void;
  /** Whether the next set of the Session is expected on this Exercise. */
  current: boolean;
  focus: number;
  onRecord: (entry: SetLogEntry) => void;
  /** Logs the open row, which then is no longer one. */
  onLog: (row: OpenRow) => void;
  onUpdate: (setLogId: string, entry: SetLogEntry) => void;
  onDelete: (setLogId: string) => void;
  /** Swap, skip and move, for an unfinished Session; null when the plan can no longer change. */
  changes: PlanChanges | null;
}) {
  const name = exerciseNameOf(exercise);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [helper, setHelper] = useState<"plates" | "warm-up" | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  // What has been typed over a Set Log and not yet left, by Set Log; each valid change of it is saved at once.
  const [edits, setEdits] = useState<Record<string, Partial<SetDraft> & { note?: string }>>({});
  const { logged, open } = setRows(exercise, history, draft, unit);

  const editOf = (log: SessionExercise["setLogs"][number], typed: Partial<SetDraft> & { note?: string }) =>
    editedSetLog({
      name,
      loadType: exercise.loadType,
      measure: exercise.measure,
      unit,
      unilateral: exercise.unilateral,
      initial: log,
      typed,
    });
  const edit = (log: SessionExercise["setLogs"][number], changed: Partial<SetDraft> & { note?: string }) => {
    const typed = { ...edits[log.id], ...changed };
    setEdits({ ...edits, [log.id]: typed });
    const { entry, problems } = editOf(log, typed);
    if (problems.length === 0) onUpdate(log.id, typed.note === undefined ? entry : { ...entry, note: typed.note });
  };
  const leave = (id: string) => setEdits((all) => Object.fromEntries(Object.entries(all).filter(([other]) => other !== id)));

  const draftRow = (openIndex: number, changed: RowDraft) => {
    const rows = [...draft.rows];
    rows[openIndex] = { ...rows[openIndex], ...changed };
    onDraft({ ...draft, rows });
  };

  // Plates need a bar the Gym Profile has; warm-ups an external-weight Exercise, offered while the Session has no sets for it.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && exercise.loadType === "external" && exercise.setLogs.length === 0;
  // The helpers work toward the load of the next set, as its field reads; while it is blank, the Set Prescription's target.
  const next = open[0] ?? setRows(exercise, history, { ...draft, added: draft.added + 1 }, unit).open[0];
  const target = helperTarget(next?.load ?? "", unit, exercise.prescription?.loadKg ?? null);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps = helper === "warm-up" && profile && details && target.kind === "load" ? warmUpSets(profile, details, target, unit) : [];

  const choose = (action: () => void) => () => {
    setSheet(null);
    action();
  };
  const move = (label: string, by: -1 | 1, itemName: string, moveTo: Move) => (
    <SheetItem label={label} name={itemName} disabled={moveTo(by) === null} onPress={choose(() => changes!.onMove(moveTo(by)!))} />
  );

  const openSheet = sheet?.of === "open" ? open.find((row) => row.openIndex === sheet.openIndex) : undefined;
  const loggedSheet = sheet?.of === "logged" ? logged.find((row) => row.log.id === sheet.id) : undefined;

  return (
    <View className="gap-1">
      <SectionHeader
        testID="session-exercise-name"
        title={name}
        action={<MoreButton accessibilityLabel={`Options ${name}`} onPress={() => setSheet({ of: "exercise" })} />}
      />
      {exercise.prescription && (
        <Text className="font-body text-caption text-text-muted">
          {prescriptionSummary(
            { ...exercise.prescription, loadType: exercise.loadType, prescribedFor: exercise.loadType },
            unit,
            showRest,
            unit,
          )}
        </Text>
      )}
      <SetTableHeading exercise={exercise} unit={unit} />
      {logged.map((row) => (
        <LoggedSetRow
          key={row.log.id}
          row={row}
          exercise={exercise}
          unit={unit}
          bodyWeightKg={bodyWeightKg}
          typed={edits[row.log.id] ?? {}}
          onType={(changed) => edit(row.log, changed)}
          onBlur={() => leave(row.log.id)}
          onOptions={() => setSheet({ of: "logged", id: row.log.id })}
        />
      ))}
      {open.map((row, i) => (
        <OpenSetRow
          key={row.openIndex}
          row={row}
          exercise={exercise}
          unit={unit}
          bodyWeightKg={bodyWeightKg}
          current={current && i === 0}
          next={i === 0}
          focus={current && i === 0 ? focus : 0}
          onDraft={(changed) => draftRow(row.openIndex, changed)}
          onLog={() => onLog(row)}
          onOptions={() => setSheet({ of: "open", openIndex: row.openIndex })}
        />
      ))}
      <View className="items-start">
        <Button label="+ Add set" name={name} onPress={() => onDraft({ ...draft, added: draft.added + 1 })} />
      </View>
      {profile && hasPlates && helper === "plates" && <PlateCalculatorPanel target={target} profile={profile} unit={unit} />}
      {canWarmUp && helper === "warm-up" && (
        <WarmUpPanel
          target={target}
          sets={warmUps}
          unit={unit}
          name={name}
          onInsert={() => {
            for (const { loadKg: warmUpKg, reps } of warmUps) {
              for (const warmUpSide of exercise.unilateral ? SIDES : [null]) {
                onRecord({ setType: "warm-up", amount: reps, loadKg: warmUpKg, rir: null, side: warmUpSide });
              }
            }
            setHelper(null);
          }}
        />
      )}
      {details && <DemoSheet exercise={details} visible={demoOpen} onClose={() => setDemoOpen(false)} />}
      {sheet?.of === "exercise" && (
        <BottomSheet title={name} onClose={() => setSheet(null)}>
          <View>
            {details && <SheetItem label="Demo" name={name} onPress={choose(() => setDemoOpen(true))} />}
            {hasPlates && <SheetItem label="Plates" name={name} onPress={choose(() => setHelper(helper === "plates" ? null : "plates"))} />}
            {canWarmUp && (
              <SheetItem label="Warm-up" name={name} onPress={choose(() => setHelper(helper === "warm-up" ? null : "warm-up"))} />
            )}
            {changes && (
              <>
                <SheetItem label="Swap" name={name} onPress={choose(changes.onSwap)} />
                {move("Move up", -1, name, changes.moveTo)}
                {move("Move down", 1, name, changes.moveTo)}
                {changes.superset && move("Move Superset up", -1, changes.superset.name, changes.superset.moveTo)}
                {changes.superset && move("Move Superset down", 1, changes.superset.name, changes.superset.moveTo)}
                <SheetItem label="Skip" name={name} onPress={choose(changes.onSkip)} />
              </>
            )}
          </View>
        </BottomSheet>
      )}
      {openSheet && (
        <SetSheet
          exercise={exercise}
          number={openSheet.number}
          setType={openSheet.setType}
          side={openSheet.side}
          rir={openSheet.rir}
          note={openSheet.note}
          onChange={(changed) => draftRow(openSheet.openIndex, changed)}
          remove={
            openSheet.removable
              ? {
                  label: "Remove set",
                  onPress: () => onDraft({ rows: draft.rows.toSpliced(openSheet.openIndex, 1), added: draft.added - 1 }),
                }
              : null
          }
          onClose={() => setSheet(null)}
        />
      )}
      {loggedSheet && (
        <SetSheet
          exercise={exercise}
          number={loggedSheet.number}
          {...editOf(loggedSheet.log, edits[loggedSheet.log.id] ?? {}).draft}
          note={edits[loggedSheet.log.id]?.note ?? loggedSheet.log.note ?? ""}
          problems={edits[loggedSheet.log.id] && editOf(loggedSheet.log, edits[loggedSheet.log.id]!).problems}
          onChange={(changed) => edit(loggedSheet.log, changed)}
          remove={{ label: "Delete set", onPress: () => onDelete(loggedSheet.log.id) }}
          onClose={() => {
            leave(loggedSheet.log.id);
            setSheet(null);
          }}
        />
      )}
    </View>
  );
}

/** An Exercise skipped or swapped away: kept in the Session with the sets already recorded on it. */
export function NotPerformedExercise({
  exercise,
  unit,
  bodyWeightKg,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: number | null;
}) {
  return (
    <View className="gap-1">
      <Text className="font-body text-caption text-text-muted">
        {NOT_PERFORMED_LABEL[exercise.status as keyof typeof NOT_PERFORMED_LABEL]}
      </Text>
      <Text testID="not-performed-name" className="font-strong text-body text-text">
        {exerciseNameOf(exercise)}
      </Text>
      {exercise.setLogs.map((log, i) => (
        <View key={log.id} className="flex-row flex-wrap items-baseline gap-x-3">
          <Text testID="not-performed-set-log" className="font-body text-body text-text">
            {`${i + 1}. ${setLogText(log, exercise.loadType, unit)}`}
          </Text>
          <EffectiveLoad testID="effective-load" loadType={exercise.loadType} loadKg={log.loadKg} bodyWeightKg={bodyWeightKg} unit={unit} />
        </View>
      ))}
    </View>
  );
}
