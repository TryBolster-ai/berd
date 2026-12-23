import { type ReactNode, useRef } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { FaIcon } from "../../../components/FaIcon";
import { EditorNotice } from "../EditorNotice";
import type { EditorProps } from "../registry";
import { NotOpened } from "./NotOpened";
import { OldFormatBar } from "./OldFormatBar";
import { isOldFormat, type OfficeSession } from "./session";
import { useOfficeFile, useOfficeHandle } from "./useOfficeFile";

/** Documents, spreadsheets and slides, in the editors that office/ builds. */
export default function OfficeEditor(props: EditorProps) {
  const { file, version } = props;
  const place = useRef<HTMLDivElement>(null);
  const session = useOfficeFile(props, place);
  return (
    <div className="h-full flex flex-col min-h-0">
      {isOldFormat(file) && session && (
        <OldFormatBar
          file={file}
          isVersion={Boolean(version)}
          session={session}
        />
      )}
      {/* The editor lies above this and not inside it, see stage.ts. So Tab would pass
          it by without something here that sends the keyboard there. */}
      <button type="button" className="sr-only" onFocus={session?.focus}>
        Go to the editor
      </button>
      <div ref={place} className="flex-1 min-h-0">
        {session && <Over session={session} file={file} />}
      </div>
    </div>
  );
}

/** What HQ shows in front of the editor. */
function Over({
  session,
  file,
}: {
  session: OfficeSession;
  file: EditorProps["file"];
}) {
  const { phase, problem, notice } = useStore(session.view);
  useOfficeHandle(session, file.id, phase === "open");
  return createPortal(
    <>
      {phase !== "open" && (
        <div
          className="absolute inset-0 overflow-auto"
          style={{ background: "var(--b-page)" }}
        >
          {phase === "opening" && (
            <EditorNotice problem={null} onRetry={session.retry} />
          )}
          {phase === "failed" && (
            <NotOpened file={file} problem={problem} onRetry={session.retry} />
          )}
          {phase === "missing" && (
            <NotOpened
              file={file}
              problem="This HQ server has no office editors. You can download the file and open it on your computer."
            />
          )}
        </div>
      )}
      {notice === "cut off" && (
        <Notice icon="refresh">
          HQ cannot be reached. You can go on editing when it is back.
        </Notice>
      )}
      {notice === "stranded" && (
        <Notice icon="warning">
          This file changed elsewhere, and your last changes could not be saved.
          Copy what you need before you load it again.
          <button
            type="button"
            className="b-btn b-btn-secondary shrink-0"
            onClick={session.retry}
          >
            Load again
          </button>
        </Notice>
      )}
    </>,
    session.stage.over,
  );
}

/** Lies over the editor, so that nothing moves while somebody reads or types. */
function Notice({
  icon,
  children,
}: {
  icon: "refresh" | "warning";
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className="absolute left-1/2 bottom-12 -translate-x-1/2 flex items-center gap-2.5 px-3.5 py-2 rounded-(--b-radius) text-sm"
      style={{
        background: "var(--b-orange-100)",
        color: "var(--b-orange-900)",
        boxShadow: "var(--b-shadow-md)",
      }}
    >
      <FaIcon
        name={icon}
        spin={icon === "refresh"}
        className="w-3.5 h-3.5 shrink-0"
      />
      {children}
    </div>
  );
}
