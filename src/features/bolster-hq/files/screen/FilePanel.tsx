import { createPortal } from "react-dom";
import { usePeek } from "../database/peek/usePeek";
import { AgentPanel } from "../panels/AgentPanel";
import { CommentsPanel } from "../panels/CommentsPanel";
import { HistoryPanel } from "../panels/HistoryPanel";
import type { HqFile } from "../types";
import { useFile } from "../useFiles";
import { useOpenFile } from "./useOpenFile";
import { useRoomForPanel } from "./useRoomForPanel";

const PANELS = {
  agent: AgentPanel,
  comments: CommentsPanel,
  history: HistoryPanel,
};

/**
 * The panel beside a file, about whatever is open: the file, or a row that is open
 * beside it or over it. A row that lies over the file has the panel in it, as it would
 * be behind the row otherwise.
 *
 * @param file the one on the screen
 */
export function FilePanel({ file }: { file: HqFile }) {
  const panel = useOpenFile((s) => s.panel);
  const openId = useOpenFile((s) => s.fileId) ?? file.id;
  const subject = useFile(openId) ?? file;
  const hasVersion = useOpenFile((s) => s.version !== null);
  const place = usePeek((s) => s.panelPlace);
  const Panel = panel && PANELS[panel];
  // In a row that lies over the file it takes nothing from the file.
  useRoomForPanel(Boolean(Panel) && !place);
  if (!Panel) return null;
  const aside = (
    // On a phone it covers the file, and lies under an earlier version, which someone
    // chose in it to read.
    <aside
      // Escape closes it before the row it is about, see useLeavePeek.
      data-file-panel
      className={`${hasVersion ? "" : "max-md:absolute max-md:inset-0 max-md:z-10"} md:w-88 shrink-0 flex flex-col min-h-0`}
      style={{
        background: "var(--b-white)",
        borderLeft: "1px solid var(--b-line-card)",
      }}
    >
      <Panel file={subject} />
    </aside>
  );
  return place ? createPortal(aside, place) : aside;
}
