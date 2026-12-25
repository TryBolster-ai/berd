import { Empty, Muted, plural } from "@/features/bolster-hq/products/parts";
import { BusyLine } from "@/features/bolster-hq/products/setup/pieces";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { FileList } from "./FileList";
import { Lines } from "./Lines";
import { SidePanel } from "./SidePanel";
import type { Difference } from "./useDifference";

/** Every file that is different from the newest code, whether the agent changed it or the
    person did, and whether it was sent or not. */
export function ChangesPanel({
  difference: { files, error },
  onClose,
}: {
  difference: Difference;
  onClose: () => void;
}) {
  return (
    <SidePanel
      title="Changes"
      end={
        files?.length ? (
          <Muted>
            {plural(files.length, "file")} <Lines files={files} />
          </Muted>
        ) : null
      }
      onClose={onClose}
    >
      <ErrorText>{error}</ErrorText>
      {!files && !error && <BusyLine>Looking at the files</BusyLine>}
      {files?.length === 0 && <Empty>Nothing is different yet</Empty>}
      {files && files.length > 0 && <FileList files={files} />}
    </SidePanel>
  );
}
