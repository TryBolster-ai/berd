import { Empty, Muted, plural } from "@/features/bolster-hq/products/parts";
import { BusyLine } from "@/features/bolster-hq/products/setup/pieces";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { FileList } from "../work/FileList";
import { Lines } from "../work/Lines";
import type { Difference } from "../work/useDifference";
import { useInPanel } from "./inPanel";
import { Markable } from "./Markable";
import { showTab } from "./side";
import { fileTab } from "./tabs";

/** Every file that is different from the newest code, whether the agent changed it or the
    person did, and whether it was sent or not. What the panel can show opens from here:
    otherwise the person would look for the place in a long conversation where the agent
    wrote it. */
export function ChangesTab({
  difference: { files, error },
  folder,
}: {
  difference: Difference;
  folder: string;
}) {
  const { changeId } = useInPanel();
  const onOpen = (path: string) =>
    showTab(changeId, fileTab(`${folder}/${path}`));
  return (
    <Markable of="the list of changes">
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll px-4 py-3 space-y-2">
        <ErrorText>{error}</ErrorText>
        {!files && !error && <BusyLine>Looking at the files</BusyLine>}
        {files?.length === 0 && <Empty>Nothing is different yet</Empty>}
        {files && files.length > 0 && (
          <>
            <Muted className="block">
              {plural(files.length, "file")} <Lines files={files} />
            </Muted>
            <FileList files={files} onOpen={onOpen} />
          </>
        )}
      </div>
    </Markable>
  );
}
