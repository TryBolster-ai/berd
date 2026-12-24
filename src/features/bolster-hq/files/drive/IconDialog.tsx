import { HqDialog } from "../../components/HqDialog";
import type { HqFile } from "../types";
import { IconChoices } from "../ui/IconChoices";

/** For a menu, which is gone when this shows, so there is nothing for it to stand at. */
export function IconDialog({
  file,
  onClose,
}: {
  file: HqFile;
  onClose: () => void;
}) {
  return (
    <HqDialog title="Change icon" onClose={onClose}>
      <div className="flex justify-center">
        <IconChoices file={file} onClose={onClose} />
      </div>
    </HqDialog>
  );
}
