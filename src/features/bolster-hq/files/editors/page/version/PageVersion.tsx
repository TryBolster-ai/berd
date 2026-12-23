import { PageChanges } from "../../../panels/history/PageChanges";
import type { FileVersion, HqFile } from "../../../types";

/** A page as it was, to read: with what changed in that version marked by whom, which
    can be switched off. Nothing in it can be changed. */
export function PageVersion({
  file,
  version,
}: {
  file: HqFile;
  version: FileVersion;
}) {
  // Each version starts at its top, without what was open in another one.
  return <PageChanges key={version.id} file={file} version={version} />;
}
