import { useEffect } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { showSave } from "../../editors/saveState";
import { usePending } from "../store/pending";

/** What the header of the file says about saving. In a page the header is about the
    page, which saves by itself. */
export function useSaveInHeader(databaseId: string, isPending: boolean) {
  const cutOff = usePending((s) => s.cutOff);
  useEffect(() => {
    if (!isPending) showSave(databaseId, "saved");
    else if (cutOff) showSave(databaseId, "failed", "Not saved yet");
    else showSave(databaseId, "saving");
  }, [databaseId, isPending, cutOff]);
}

/** Says that changes are only on this screen, as long as HQ cannot be reached. They go
    on by themselves, so there is nothing to press. */
export function NotSaved({ isPending }: { isPending: boolean }) {
  const cutOff = usePending((s) => s.cutOff);
  // Always there, so that a screen reader says it when it changes.
  return (
    <div role="status">
      {isPending && cutOff && (
        <p className="b-db-not-saved">
          <FaIcon name="warning" className="h-3.5 w-3.5 shrink-0" />
          HQ cannot be reached. Keep this open, and your changes are saved as
          soon as it can.
        </p>
      )}
    </div>
  );
}
