import { HqDialog } from "../../../components/HqDialog";
import { openExternalUrl } from "../../../platform/bridge";

/** Before a link in a file is opened. The words of a link can say one thing and lead to
    another, and the editor's frame could open one that nobody clicked. So the person
    sees the address, and the click that opens it is one in HQ. */
export function LinkDialog({
  url,
  onClose,
}: {
  url: string;
  onClose: () => void;
}) {
  return (
    <HqDialog
      title="Open this link?"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="b-btn b-btn-secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="b-btn b-btn-primary"
            data-start-here
            onClick={() => {
              void openExternalUrl(url);
              onClose();
            }}
          >
            Open
          </button>
        </>
      }
    >
      <p className="text-sm break-all max-h-40 overflow-auto">{url}</p>
    </HqDialog>
  );
}
