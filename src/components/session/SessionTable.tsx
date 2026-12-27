import { memo, useMemo } from "react";
import type { SessionExercise, SetLogEntry } from "../../data/sessions";
import type { GymProfile } from "../../domain/gym-profile";
import type { Kg, WeightUnit } from "../../domain/units";
import { ExerciseSets, type FocusRequest } from "./ExerciseSets";
import { liveRecords } from "./sessionSteps";
import type { Past } from "./sessionStore";
import type { FocusField } from "./SetTable";
import type { ExerciseDraft, OpenRow } from "./setRows";

/** What a table asks of the Session around it, each for the Session Exercise with the `id`. The same for as long as the screen is up. */
export interface TableActions {
  onDraft: (id: string, draft: ExerciseDraft) => void;
  onFocused: () => void;
  onField: (id: string, key: number, field: FocusField | null) => void;
  onLog: (id: string, table: ExerciseDraft, row: OpenRow) => void;
  onUpdate: (setLogId: string, entry: SetLogEntry) => void;
  onHold: (setLogId: string, entry: SetLogEntry | null) => void;
  onCommit: () => void;
  onPlace: (places: { id: string; place: number }[]) => void;
  onDelete: (setLogId: string) => void;
  onUnlog: (setLogId: string) => void;
  onRemove: (exercise: SessionExercise, table: ExerciseDraft, row: OpenRow) => void;
  onSwap: (id: string) => void;
  onSkip: (id: string) => void;
  onReorder: () => void;
  /** Opens what the Exercise is done back to back with. */
  onSuperset: (id: string) => void;
  /** Shows the Exercise's sets, or only its name. */
  onToggle: (id: string) => void;
  /** Makes the Exercise the one to do next. */
  onPlay: (id: string) => void;
  /** Goes back to the player as it is; undefined where there is none. */
  onResume: (() => void) | undefined;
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
  open,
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
  /** Whether its sets are shown, not only its name. */
  open: boolean;
  focus: FocusRequest | null;
  unfinished: boolean;
  /** Whether there is another Exercise to put it before or after, or to do it with. */
  canReorder: boolean;
  actions: TableActions;
}) {
  const { id } = exercise;
  const records = useMemo(
    () => liveRecords(exercise, past, { sessionId, startedAt, bodyWeightKg }),
    [exercise, past, sessionId, startedAt, bodyWeightKg],
  );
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
      open={open}
      onToggle={() => actions.onToggle(id)}
      onPlay={() => actions.onPlay(id)}
      focus={focus}
      onFocused={actions.onFocused}
      onField={(key, field) => actions.onField(id, key, field)}
      onLog={(table, row) => actions.onLog(id, table, row)}
      onUpdate={actions.onUpdate}
      onHold={actions.onHold}
      onCommit={actions.onCommit}
      onPlace={actions.onPlace}
      onDelete={actions.onDelete}
      onUnlog={actions.onUnlog}
      onRemove={(table, row) => actions.onRemove(exercise, table, row)}
      onResume={current ? (actions.onResume ?? null) : null}
      changes={
        unfinished
          ? {
              onSwap: () => actions.onSwap(id),
              onSkip: () => actions.onSkip(id),
              onReorder: canReorder ? actions.onReorder : null,
              onSuperset: canReorder ? () => actions.onSuperset(id) : null,
            }
          : null
      }
    />
  );
});
