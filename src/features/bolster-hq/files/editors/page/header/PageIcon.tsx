import type { HqFile } from "@/features/bolster-hq/files/types";
import { IconChoices } from "@/features/bolster-hq/files/ui/IconChoices";
import { Popup } from "@/features/bolster-hq/files/ui/Menu";
import { OwnIcon } from "@/features/bolster-hq/files/ui/OwnIcon";

/** The emoji or own picture above the name. */
export function PageIcon({
  file,
  readOnly,
  isOpen,
  onOpen,
}: {
  file: HqFile;
  readOnly: boolean;
  isOpen: boolean;
  onOpen: (open: boolean) => void;
}) {
  if (!file.icon) return null;
  const face = <OwnIcon icon={file.icon} className="b-page-icon-picture" />;
  if (readOnly)
    return (
      <span className="b-page-icon" aria-hidden="true">
        {face}
      </span>
    );
  return (
    <Popup
      open={isOpen}
      onOpenChange={onOpen}
      trigger={
        <button
          type="button"
          className="b-page-icon"
          aria-label="Change icon"
          data-opens-emoji
        >
          {face}
        </button>
      }
    >
      <IconChoices file={file} onClose={() => onOpen(false)} />
    </Popup>
  );
}
