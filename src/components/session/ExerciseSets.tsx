import { useEffect, useEffectEvent, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import type { Exercise } from "../../data/api";
import type { SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import { helperTarget } from "../../domain/helper-target";
import type { NewPersonalRecord } from "../../domain/personal-records";
import { platesApply } from "../../domain/plates";
import { SIDES } from "../../domain/set-log";
import type { Kg, WeightUnit } from "../../domain/units";
import { warmUpSets } from "../../domain/warm-up";
import { DemoSheet, PlateCalculatorPanel, WarmUpPanel } from "../SessionHelpers";
import { editedSetLog, setLogText, type SetDraft } from "../SetLogForm";
import { prescriptionSummary } from "../SetPrescriptionForm";
import { exerciseNameOf } from "../sessionFormat";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { MoreButton } from "../ui/HeaderMenu";
import { ListRow } from "../ui/ListRow";
import { SectionHeader } from "../ui/SectionHeader";
import { SetSheet } from "./SetSheet";
import { EffectiveLoad, LoggedSetRow, OpenSetRow, SetTableHeading, type FocusField } from "./SetTable";
import {
  addRow,
  removeRow,
  setRows,
  typeInto,
  type ExerciseDraft,
  type ExerciseHistory,
  type LoggedRow,
  type OpenRow,
  type RowDraft,
} from "./setRows";

const NOT_PERFORMED_LABEL = { skipped: "Skipped", swapped: "Swapped out" } as const;

/** What can still be changed of an unfinished Session's plan. */
export interface PlanChanges {
  onSwap: () => void;
  onSkip: () => void;
  /** Opens the reordering of the Session's Exercises; null when there is only one. */
  onReorder: (() => void) | null;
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
 * its first set; a unilateral Exercise's are done on each side, so each step is inserted as a left and a right Set Log.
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
  focus,
  onFocused,
  onField,
  onRecord,
  onLog,
  onUpdate,
  onHold,
  onCommit,
  onPlace,
  onDelete,
  changes,
}: {
  exercise: SessionExercise;
  /** The Exercise's metadata; null if it no longer exists. */
  details: Exercise | null;
  history: ExerciseHistory;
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
  /** The focus asked of this Exercise's next set, until it has been taken. */
  focus: FocusRequest | null;
  onFocused: () => void;
  /** The field that takes the focus of the open row with the `key`; null when the row goes. */
  onField: (key: number, field: FocusField | null) => void;
  onRecord: (entry: SetLogEntry) => void;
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
  const moved = logged.filter((row) => row.log.place !== row.number - 1).map((row) => ({ id: row.log.id, place: row.number - 1 }));
  const movedKey = moved.map(({ id, place }) => `${id}:${place}`).join();
  const keepPlaces = useEffectEvent(() => onPlace(moved));
  useEffect(() => {
    if (movedKey) keepPlaces();
  }, [movedKey]);

  const draftRow = (key: number, changed: RowDraft) => onDraft(typeInto(table, key, changed));

  // Plates need a bar the Gym Profile has; warm-ups an external-weight Exercise, offered while the Session has no sets for it.
  const hasPlates = profile !== null && details !== null && platesApply(profile, details);
  const canWarmUp = profile !== null && exercise.loadType === "external" && exercise.setLogs.length === 0;
  // The helpers work toward the load of the next set, as its field reads; while it is blank, the Set Prescription's target.
  const next = open[0] ?? setRows(exercise, history, addRow(table, exercise), unit).rows.findLast((row) => row.kind === "open");
  const target = helperTarget(next?.load ?? "", unit, exercise.prescription?.loadKg ?? null);
  // Worked out only while the warm-up panel is open, so typing a load with it closed does no work.
  const warmUps = helper === "warm-up" && profile && details && target.kind === "load" ? warmUpSets(profile, details, target, unit) : [];

  // A focused field gets the keyboard back on Android when the sheet's window closes, over the buttons below the table.
  const showSheet = (opened: OpenSheet) => {
    Keyboard.dismiss();
    // Opening a sheet leaves whatever field was being edited.
    onCommit();
    setEdits({});
    setSheet(opened);
  };
  const choose = (action: () => void) => () => {
    setSheet(null);
    action();
  };
  const openSheet = sheet?.of === "open" ? open.find((row) => row.key === sheet.key) : undefined;
  const loggedSheet = sheet?.of === "logged" ? logged.find((row) => row.log.id === sheet.id) : undefined;

  return (
    <View className="gap-1">
      <SectionHeader
        testID="session-exercise-name"
        title={name}
        action={<MoreButton accessibilityLabel={`Options ${name}`} onPress={() => showSheet({ of: "exercise" })} />}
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
      {/* The rows touch: each draws 4 dp inside its press area, which leaves 8 dp between what shows. */}
      <View>
        <SetTableHeading exercise={exercise} unit={unit} />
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
              onOptions={() => showSheet({ of: "logged", id: row.log.id })}
            />
          ) : (
            <OpenSetRow
              key={row.key}
              row={row}
              exercise={exercise}
              unit={unit}
              bodyWeightKg={bodyWeightKg}
              current={current && row === open[0]}
              next={row === open[0]}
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
      <View className="items-start">
        <Button label="+ Add set" name={name} onPress={() => onDraft(addRow(table, exercise))} />
      </View>
      {profile && hasPlates && helper === "plates" && <PlateCalculatorPanel target={target} profile={profile} unit={unit} />}
      {canWarmUp && helper === "warm-up" && (
        <WarmUpPanel
          target={target}
          sets={warmUps}
          unit={unit}
          name={name}
          onInsert={() => {
            onDraft(table);
            for (const { loadKg: warmUpKg, reps } of warmUps) {
              for (const warmUpSide of exercise.unilateral ? SIDES : [null]) {
                onRecord({ setType: "warm-up", measure: "reps", amount: reps, loadKg: warmUpKg, rir: null, side: warmUpSide });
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
            {details && <ListRow chevron={false} title="Demo" name={name} onPress={choose(() => setDemoOpen(true))} />}
            {hasPlates && (
              <ListRow
                chevron={false}
                title="Plates"
                name={name}
                onPress={choose(() => setHelper(helper === "plates" ? null : "plates"))}
              />
            )}
            {canWarmUp && (
              <ListRow
                chevron={false}
                title="Warm-up"
                name={name}
                onPress={choose(() => setHelper(helper === "warm-up" ? null : "warm-up"))}
              />
            )}
            {changes && (
              <>
                <ListRow chevron={false} title="Swap" name={name} onPress={choose(changes.onSwap)} />
                <ListRow
                  chevron={false}
                  title="Reorder"
                  name={name}
                  disabled={changes.onReorder === null}
                  onPress={choose(() => changes.onReorder?.())}
                />
                <ListRow chevron={false} title="Skip" name={name} onPress={choose(changes.onSkip)} />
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
          onChange={(changed) => draftRow(openSheet.key, changed)}
          remove={openSheet.removable ? { label: "Remove set", onPress: () => onDraft(removeRow(table, openSheet.key)) } : null}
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

/** An Exercise skipped or swapped away: kept in the Session with the sets already recorded on it. */
export function NotPerformedExercise({
  exercise,
  unit,
  bodyWeightKg,
}: {
  exercise: SessionExercise;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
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
