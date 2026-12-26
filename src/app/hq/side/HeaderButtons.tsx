import { useEffect, useRef } from "react";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type { FileChange } from "@/shared/api/git";
import { Lines } from "../work/Lines";
import { closeSide, showTab, useSide } from "./side";

/** Single sidebar toggle in the header of the change: opens the panel on whichever tab was
    last in front (Preview, Design, Changes, Terminal, or an open page/file), and closes it
    when open. */
export function HeaderButtons({
  changeId,
  files,
}: {
  changeId: string;
  /** What is different, or null while nobody knows. */
  files: FileChange[] | null;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const { isOpen, front } = useSide(changeId);
  useKeyboardAfterClosing(changeId, button);
  return (
    <Button
      ref={button}
      icon="panelRight"
      aria-pressed={isOpen}
      title="Sidebar (⌘\)"
      className={isOpen ? "b-btn-selected" : undefined}
      onClick={() =>
        isOpen ? closeSide(changeId, "person") : showTab(changeId, front)
      }
    >
      Sidebar
      {files && files.length > 0 && (
        <span className="contents @max-2xl/work:hidden">
          <Lines files={files} />
        </span>
      )}
    </Button>
  );
}

/** The keyboard was in the panel, which is gone. Nobody who is writing elsewhere loses it. */
function useKeyboardAfterClosing(
  changeId: string,
  button: { current: HTMLButtonElement | null },
) {
  const { isOpen } = useSide(changeId);
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (wasOpen.current && !isOpen && document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen, button]);
}
