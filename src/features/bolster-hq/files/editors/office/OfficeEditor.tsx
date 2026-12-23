import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { FaIcon } from "../../../components/FaIcon";
import type { FileKind } from "../../types";
import { EditorNotice } from "../EditorNotice";
import type { EditorProps } from "../registry";
import { AskPassword } from "./AskPassword";
import { CopyBar } from "./CopyBar";
import { LinkDialog } from "./LinkDialog";
import { LossBar } from "./LossBar";
import { NotOpened } from "./NotOpened";
import type { OfficeSession } from "./session";
import { useOfficeFile, useOfficeHandle } from "./useOfficeFile";

/** Documents, spreadsheets and slides, in the editors that office/ builds. */
export default function OfficeEditor(props: EditorProps) {
  const { file, version } = props;
  const place = useRef<HTMLDivElement>(null);
  const session = useOfficeFile(props, place);
  return (
    <div className="h-full flex flex-col min-h-0">
      {session && (
        <CopyBar file={file} isVersion={Boolean(version)} session={session} />
      )}
      {session && <LossBar session={session} />}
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

/** Longer than it takes once the browser has the editors. */
const LONG_MS = 4_000;

/** The first time on a slow connection, the editors take a while to arrive. Nobody
    should think that it has stopped. */
function Opening() {
  const [isLong, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(setLong, LONG_MS, true);
    return () => clearTimeout(timer);
  }, []);
  return (
    <EditorNotice
      problem={null}
      loading={
        isLong
          ? "Still opening. This takes longer the first time, or when a file is large."
          : "Opening"
      }
      onRetry={() => {}}
    />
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
  const { phase, problem, notice, link, ...now } = useStore(session.view);
  const { isPhone, isReading, isLocked, canGoBack } = now;
  useOfficeHandle(session, file, phase === "open");
  return createPortal(
    <>
      {phase !== "open" && (
        <div
          className="absolute inset-0 overflow-auto"
          style={{ background: "var(--b-page)" }}
        >
          {phase === "opening" && <Opening />}
          {phase === "failed" && (
            <NotOpened
              file={file}
              problem={problem}
              onRetry={session.retry}
              onGoBack={
                canGoBack && !session.readOnly
                  ? () => session.goBack()
                  : undefined
              }
            />
          )}
          {phase === "refused" && <NotOpened file={file} problem={problem} />}
          {phase === "locked" && (
            <AskPassword
              file={file}
              problem={problem}
              onGive={session.unlock}
            />
          )}
          {phase === "missing" && (
            <NotOpened
              file={file}
              problem="This HQ server has no office editors. You can download the file and open it on your computer."
            />
          )}
        </div>
      )}
      {isPhone && phase === "open" && !isLocked && (
        <EditOnPhone
          session={session}
          on={!isReading}
          place={ABOVE[file.kind] ?? "bottom-4"}
        />
      )}
      {notice === "cut off" && (
        <Notice icon="refresh">
          HQ cannot be reached. You can go on editing when it is back.
        </Notice>
      )}
      {notice === "loading" && (
        <Notice icon="refresh">
          This file is being loaded again. You can go on in a moment.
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
      {link && <LinkDialog url={link} onClose={session.closeLink} />}
    </>,
    session.stage.over,
  );
}

/** What is at the bottom of the screen on a phone, for the button to keep clear of: the tabs
    of a spreadsheet, and the row of small slides. */
const ABOVE: Partial<Record<FileKind, string>> = {
  sheet: "bottom-14",
  slides: "bottom-40",
};

/** Only on a phone. Everywhere else a file is open to edit from the start. */
function EditOnPhone({
  session,
  on,
  place,
}: {
  session: OfficeSession;
  on: boolean;
  place: string;
}) {
  if (!session.isLive || session.readOnly) return null;
  return (
    <button
      type="button"
      className={`b-btn ${on ? "b-btn-secondary" : "b-btn-primary"} absolute right-4 ${place}`}
      style={{ boxShadow: "var(--b-shadow-md)" }}
      onClick={() => session.setReading(on)}
    >
      <FaIcon name={on ? "check" : "pencil"} className="w-3.5 h-3.5" />
      {on ? "Done" : "Edit"}
    </button>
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
