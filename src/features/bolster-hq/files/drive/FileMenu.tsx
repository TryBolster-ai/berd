import { FaIcon } from "../../components/FaIcon";
import type { HqFile } from "../types";
import { DropMenu } from "../ui/Menu";
import { describeFile } from "./actions";
import { fileEntries, type MenuPlace } from "./fileEntries";
import { FilesLayer } from "./FilesLayer";

/** Everything one can do with a file or several, from a button. The list and the
    sidebar give the same on a right click. */
export function FileMenuButton({
  files,
  small = false,
  ...place
}: { files: HqFile[]; small?: boolean } & MenuPlace) {
  const label =
    files.length === 1
      ? describeFile(files[0])
      : `Actions for ${files.length} files`;
  return (
    <DropMenu entries={fileEntries(files, place)}>
      <button
        type="button"
        aria-label={label}
        title="More"
        disabled={files.length === 0}
        className={`${small ? "p-1" : "p-2"} rounded-(--b-radius) b-hover-btn shrink-0`}
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="ellipsis" className={small ? "w-3.5 h-3.5" : "w-4 h-4"} />
      </button>
    </DropMenu>
  );
}

/** The same for an open file, which can be on the screen without the list and the
    sidebar. So it brings the dialogs along. */
export function FileMenu({ files }: { files: HqFile[] }) {
  return (
    <>
      <FileMenuButton files={files} />
      <FilesLayer />
    </>
  );
}
