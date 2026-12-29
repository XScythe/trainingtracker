import type { DeletedCardioLog } from "../data/sessions";
import { useAppData } from "./AppDataProvider";
import { Snackbar } from "./ui/Snackbar";
import { useWhileUndoable } from "./useUndoableDelete";

/** Deletes a Session's Cardio Logs, the last one with Undo for a moment. `onChange` is told of both. */
export function useDeletedCardio(onChange: () => void) {
  const api = useAppData();
  const [deleted, setDeleted] = useWhileUndoable<DeletedCardioLog>();
  return {
    remove: (id: string) => {
      setDeleted(api.deleteCardioLog(id));
      onChange();
    },
    snackbar: deleted && (
      <Snackbar
        message="Cardio deleted"
        actionLabel="Undo"
        onAction={() => {
          api.restoreCardioLog(deleted);
          setDeleted(null);
          onChange();
        }}
      />
    ),
  };
}
