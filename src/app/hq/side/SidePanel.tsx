import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { ResizeHandle } from "@/features/bolster-hq/components/ResizeHandle";
import type {
  Change,
  ProductDetail,
} from "@/features/bolster-hq/products/types";
import { PageLine } from "../browser/PageLine";
import { useHasBrowser } from "../browser/pages";
import type { LocalWork } from "../localWork";
import type { Difference } from "../work/useDifference";
import { ChangesTab } from "./ChangesTab";
import { DesignSide } from "./DesignSide";
import { FileTab } from "./FileTab";
import { type InPanel, InPanelProvider, type Markable } from "./inPanel";
import { MarkUpButton } from "./MarkUpButton";
import { MarkUpHere } from "./MarkUpHere";
import { NoFolder } from "./NoFolder";
import { PageTab } from "./PageTab";
import { PreviewTab } from "./PreviewTab";
import type { Preview } from "./preview/usePreview";
import { showEmptyPage } from "./showPage";
import { closeSide, type TabKey, useSide } from "./side";
import { PANEL_ID, TabStrip, tabId } from "./TabStrip";
import { openedIn } from "./tabs";
import { TerminalTab } from "./TerminalTab";
import type { PanelRoom } from "./usePanelSize";

interface SidePanelProps {
  detail: ProductDetail;
  change: Change;
  work: LocalWork;
  preview: Preview;
  difference: Difference;
  room: PanelRoom;
  /** The folder of the change is there. */
  hasFolder: boolean;
  /** The message box can be written in. */
  takesWords: boolean;
}

/** Everything that can be seen beside the conversation of a change, in one panel: the running
    app, the design, what is different, web pages and files. There used to be one panel for
    each, of which one could be open, and all else opened somewhere outside.

    In a narrow window it lies over the conversation. */
export function SidePanel(props: SidePanelProps) {
  const { isOpen } = useSide(props.change.id);
  return isOpen ? <Open {...props} /> : null;
}

function Open(props: SidePanelProps) {
  const { change, work, preview, room, takesWords } = props;
  const { width, isOver, wish } = room;
  const { front } = useSide(change.id);
  const hasPages = useHasBrowser();
  const [markable, onMarkable] = useState<Markable | null>(null);
  const [problem, setProblem] = useState("");
  const panel = useRef<HTMLElement>(null);
  useMessagesBeside(panel, width, isOver);
  // It was about the tab that was in front.
  // biome-ignore lint/correctness/useExhaustiveDependencies: with another tab
  useLayoutEffect(() => setProblem(""), [front]);
  const inPanel = useMemo<InPanel>(
    () => ({
      changeId: change.id,
      tab: front,
      agent: work.harness,
      takesWords,
      onMarkable,
    }),
    [change.id, front, work.harness, takesWords],
  );
  return (
    <>
      {!isOver && (
        <ResizeHandle
          direction="right"
          getStartWidth={() => width}
          onResize={wish}
          onReset={() => wish(null)}
          label="Width of the panel"
          title="Drag to make the panel wider or narrower. Double-click for half of the room"
        />
      )}
      <aside
        ref={panel}
        aria-label="Beside the conversation"
        // Over the conversation without a layer of its own: it comes after it, which is enough,
        // and HQ's menu on a narrow window and the dialogs of the panel go over everything.
        className={
          isOver
            ? "absolute inset-0 flex flex-col"
            : "shrink-0 h-full flex flex-col"
        }
        style={{
          width: isOver ? undefined : width,
          background: "var(--b-white)",
          borderLeft: isOver ? undefined : "1px solid var(--b-line-card)",
        }}
      >
        <div
          className="@container/side shrink-0 h-10 flex items-center gap-1 pl-1 pr-2"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <TabStrip
            changeId={change.id}
            isRunning={preview.state.is === "running"}
          />
          {hasPages && (
            <BarButton
              icon="plus"
              label="Open a page"
              onClick={() => showEmptyPage(change.id)}
            />
          )}
          <div className="flex-1" />
          {takesWords && (
            <MarkUpButton
              changeId={change.id}
              tab={front}
              markable={markable}
              onProblem={setProblem}
            />
          )}
          <BarButton
            icon="x"
            label="Close the panel"
            onClick={() => closeSide(change.id, "person")}
          />
        </div>
        {problem && (
          <PageLine isWrong onClose={() => setProblem("")}>
            {problem}
          </PageLine>
        )}
        <InPanelProvider value={inPanel}>
          <div
            // A tab has nothing to do with the one that was in front before it.
            key={front}
            role="tabpanel"
            id={PANEL_ID}
            aria-labelledby={tabId(front)}
            className="relative flex-1 min-h-0 flex flex-col"
          >
            {/* What the picture was taken of can be gone: the app stopped, or its page did
                not load again. The marks used to be out of reach until it came back. */}
            <MarkUpHere isElsewhere={markable !== null}>
              <InFront {...props} front={front} />
            </MarkUpHere>
          </div>
        </InPanelProvider>
      </aside>
    </>
  );
}

function InFront({
  front,
  detail,
  change,
  work,
  preview,
  difference,
  hasFolder,
}: SidePanelProps & { front: TabKey }) {
  const opened = openedIn(front);
  if (opened)
    return "page" in opened ? (
      <PageTab id={opened.page} />
    ) : (
      <FileTab path={opened.file} folder={work.folder} />
    );
  if (front === "design") return <DesignSide {...{ detail, change }} />;
  if (front === "preview") return <PreviewTab preview={preview} />;
  if (front === "terminal")
    return hasFolder ? (
      <TerminalTab
        changeId={change.id}
        sessionId={work.sessionId}
        cwd={work.folder}
      />
    ) : (
      <NoFolder changeId={change.id} />
    );
  return hasFolder ? (
    <ChangesTab difference={difference} folder={work.folder} />
  ) : (
    <NoFolder changeId={change.id} />
  );
}

function BarButton({
  icon,
  label,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="shrink-0 b-icon-btn b-hover-btn"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}

/** HQ's messages at the top right stand left of the panel. Over it each of them would stop the
    page that is shown there. See HqToaster. */
function useMessagesBeside(
  panel: { current: HTMLElement | null },
  width: number,
  isOver: boolean,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: with every other width
  useLayoutEffect(() => {
    if (isOver || !panel.current) return;
    const { style } = document.documentElement;
    const { left } = panel.current.getBoundingClientRect();
    style.setProperty(
      "--hq-side-panel",
      `${Math.round(window.innerWidth - left)}px`,
    );
    return () => void style.removeProperty("--hq-side-panel");
  }, [panel, width, isOver]);
}
