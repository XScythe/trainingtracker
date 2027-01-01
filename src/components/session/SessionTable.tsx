import { memo, useMemo } from "react";
import type { Kg, WeightUnit } from "../../domain/units";
import { ExerciseSets, type FocusRequest } from "./ExerciseSets";
import { liveRecords, type ExerciseSetsRead, type LiveSession, type OpenRow } from "./liveSessionModule";
import type { FocusField } from "./SetTable";

/** What a table asks of the screen around it, each for the Session Exercise with the `id`. The same for as long as the screen is up. */
export interface TableActions {
  onFocused: () => void;
  onField: (id: string, key: number, field: FocusField | null) => void;
  onLog: (sets: ExerciseSetsRead, row: OpenRow) => void;
  /** Says what was done to a logged set of the Exercise, while it can be taken back. */
  onUndoable: (id: string, message: string, undo: () => void) => void;
  onSwap: (id: string) => void;
  onReorder: () => void;
  /** Opens what the Exercise is done back to back with. */
  onSuperset: (id: string) => void;
  /** Takes the Exercise out of the Session, asking first where it has sets. */
  onRemove: (exercise: ExerciseSetsRead["exercise"]) => void;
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
  live,
  sets,
  startedAt,
  unit,
  bodyWeightKg,
  showRest,
  current,
  open,
  focus,
  unfinished,
  canReorder,
  actions,
}: {
  live: LiveSession;
  sets: ExerciseSetsRead;
  startedAt: number;
  unit: WeightUnit;
  bodyWeightKg: Kg | null;
  showRest: boolean;
  current: boolean;
  /** Whether its sets are shown, not only its name. */
  open: boolean;
  focus: FocusRequest | null;
  unfinished: boolean;
  /** Whether there is another Exercise to put it before or after, or to do it with. */
  canReorder: boolean;
  actions: TableActions;
}) {
  const { exercise } = sets;
  const { id } = exercise;
  const past = live.past(exercise);
  const records = useMemo(
    () => liveRecords(exercise, past, { sessionId: live.id, startedAt, bodyWeightKg }),
    [exercise, past, live, startedAt, bodyWeightKg],
  );
  return (
    <ExerciseSets
      live={live}
      sets={sets}
      records={records}
      unit={unit}
      bodyWeightKg={bodyWeightKg}
      showRest={showRest}
      current={current}
      open={open}
      onToggle={() => actions.onToggle(id)}
      onPlay={() => actions.onPlay(id)}
      focus={focus}
      onFocused={actions.onFocused}
      onField={(key, field) => actions.onField(id, key, field)}
      onLog={(row) => actions.onLog(sets, row)}
      onUndoable={(message, undo) => actions.onUndoable(id, message, undo)}
      onResume={current ? (actions.onResume ?? null) : null}
      changes={
        unfinished
          ? {
              onSwap: () => actions.onSwap(id),
              onSkip: () => live.skip([exercise], { go: false }),
              onReorder: canReorder ? actions.onReorder : null,
              onSuperset: canReorder ? () => actions.onSuperset(id) : null,
            }
          : null
      }
      onRemove={unfinished ? () => actions.onRemove(exercise) : null}
    />
  );
});
