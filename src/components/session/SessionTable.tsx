import { memo, useMemo } from "react";
import type { SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import { recordsBySet } from "../../domain/live-comparison";
import type { Kg, WeightUnit } from "../../domain/units";
import { ExerciseSets, type FocusRequest } from "./ExerciseSets";
import type { Past } from "./sessionStore";
import type { FocusField } from "./SetTable";
import type { ExerciseDraft, OpenRow } from "./setRows";

/** What a table asks of the Session around it, each for the Session Exercise with the `id`. The same for as long as the screen is up. */
export interface TableActions {
  onDraft: (id: string, draft: ExerciseDraft) => void;
  onFocused: () => void;
  onField: (id: string, key: number, field: FocusField | null) => void;
  onRecord: (id: string, entry: SetLogEntry) => void;
  onLog: (id: string, table: ExerciseDraft, row: OpenRow) => void;
  onUpdate: (setLogId: string, entry: SetLogEntry) => void;
  onHold: (setLogId: string, entry: SetLogEntry | null) => void;
  onCommit: () => void;
  onPlace: (places: { id: string; place: number }[]) => void;
  onDelete: (setLogId: string) => void;
  onSwap: (id: string) => void;
  onSkip: (id: string) => void;
  onReorder: () => void;
}

/**
 * One Exercise's set table in the live Session, with the Personal Records its sets set. It is drawn again only when something of
 * its own changed: a Session has many rows, and a digit typed or a set logged touches one table.
 */
export const SessionTable = memo(function SessionTable({
  exercise,
  startedAt,
  sessionId,
  past,
  profile,
  unit,
  bodyWeightKg,
  showRest,
  draft,
  current,
  focus,
  unfinished,
  canReorder,
  actions,
}: {
  exercise: SessionExercise;
  startedAt: number;
  sessionId: string;
  past: Past;
  profile: GymProfile | null;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
  showRest: boolean;
  draft: ExerciseDraft;
  current: boolean;
  focus: FocusRequest | null;
  unfinished: boolean;
  /** Whether there is another Exercise to put it before or after. */
  canReorder: boolean;
  actions: TableActions;
}) {
  const { id, loadType } = exercise;
  const records = useMemo(() => {
    const setLogs = [...exercise.setLogs].sort((a, b) => a.recordedAt - b.recordedAt);
    return recordsBySet(past.performances, { sessionId, startedAt, bodyWeightKg, loadType, setLogs });
  }, [exercise, past, sessionId, startedAt, bodyWeightKg, loadType]);
  return (
    <ExerciseSets
      exercise={exercise}
      details={past.details}
      history={past}
      records={records}
      profile={profile}
      unit={unit}
      bodyWeightKg={bodyWeightKg}
      showRest={showRest}
      draft={draft}
      onDraft={(changed) => actions.onDraft(id, changed)}
      current={current}
      focus={focus}
      onFocused={actions.onFocused}
      onField={(key, field) => actions.onField(id, key, field)}
      onRecord={(entry) => actions.onRecord(id, entry)}
      onLog={(table, row) => actions.onLog(id, table, row)}
      onUpdate={actions.onUpdate}
      onHold={actions.onHold}
      onCommit={actions.onCommit}
      onPlace={actions.onPlace}
      onDelete={actions.onDelete}
      changes={
        unfinished
          ? { onSwap: () => actions.onSwap(id), onSkip: () => actions.onSkip(id), onReorder: canReorder ? actions.onReorder : null }
          : null
      }
    />
  );
});
