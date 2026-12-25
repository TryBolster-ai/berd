import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type { FileChange } from "@/shared/api/git";
import { Lines } from "../work/Lines";
import { closeSide, showTab, useSide } from "./side";

/** The two things most people look at while an agent works, in the header of the change. Each
    opens the panel on its tab, and closes it when that is in front already. */
export function HeaderButtons({
  changeId,
  files,
}: {
  changeId: string;
  /** What is different, or null while nobody knows. */
  files: FileChange[] | null;
}) {
  const last = useRef<HTMLButtonElement>(null);
  useKeyboardAfterClosing(changeId, last);
  return (
    <>
      <Opens changeId={changeId} tab="changes">
        Changes
        {files && files.length > 0 && (
          <span className="contents @max-2xl/work:hidden">
            <Lines files={files} />
          </span>
        )}
      </Opens>
      <Opens changeId={changeId} tab="preview" button={last}>
        Preview
      </Opens>
    </>
  );
}

function Opens({
  changeId,
  tab,
  button,
  children,
}: {
  changeId: string;
  tab: "changes" | "preview";
  button?: { current: HTMLButtonElement | null };
  children: ReactNode;
}) {
  const { isOpen, front } = useSide(changeId);
  const isShown = isOpen && front === tab;
  return (
    <Button
      ref={button}
      aria-pressed={isShown}
      className={isShown ? "b-btn-selected" : undefined}
      onClick={() =>
        isShown ? closeSide(changeId, "person") : showTab(changeId, tab)
      }
    >
      {children}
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
