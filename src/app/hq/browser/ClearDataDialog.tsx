import { createPortal } from "react-dom";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { useAction } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { clearPageData } from "./pages";

/** Asked first, because it signs the person out of every page and nothing brings that back.
    It is for all changes: there is one store for the pages of the whole app.

    It is drawn in HQ's own element and not where the menu is. The panel can lie over the
    conversation as a layer of its own, and the dialog would be caught in it. */
export function ClearDataDialog({ onClose }: { onClose: () => void }) {
  const { busy, error, run } = useAction();
  const clear = async () => {
    if (await run(clearPageData)) onClose();
  };
  return createPortal(
    <HqDialog
      title="Clear browsing data?"
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button kind="main" disabled={busy} onClick={() => void clear()}>
            Clear it
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm">
          The pages you opened in HQ forget your sign-ins and everything else
          they stored. HQ itself and your own browser stay as they are.
        </p>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>,
    document.querySelector(".bolster-hq-root") ?? document.body,
  );
}
