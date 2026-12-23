import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../../../components/FaIcon";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { tellDone, tellProblem } from "../../drive/tell";
import { fileLink } from "../../links";
import { canDo, titleOf } from "../../types";
import { useOpenFile } from "../../screen/useOpenFile";
import { DropMenu } from "../../ui/Menu";
import { useFile } from "../../useFiles";
import { isNew, realId, whenReal } from "../store/ids";
import { useViewHere } from "../ViewContext";
import { trashRows } from "../views/rowEntries";
import { useAsOpenFile } from "./useAsOpenFile";
import { useLeavePeek } from "./useLeavePeek";
import { peekActions, usePeek } from "./usePeek";

const loadEditor = () => import("../../editors/page/PageEditor");
const PageEditor = lazy(loadEditor);
/** Fetched once the rows are there, so that the first one opens as fast as the next. */
const FETCH_AFTER_MS = 1_000;

/** A row's page beside the view it is in, or in the middle over it, so that people can
    go through rows without losing their place. */
export function Peek({ frameId }: { frameId: string }) {
  const { frame, id, how } = usePeek();
  const { rows, inPage } = useViewHere();
  useEffect(() => {
    if (frame === frameId) return peekActions.close;
  }, [frame, frameId]);
  useEffect(() => {
    // Opening a row tries again, and says so when it fails.
    const timer = setTimeout(
      () => loadEditor().catch(() => {}),
      FETCH_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  if (frame !== frameId || !id) return null;

  const at = rows.findIndex((r) => r.id === realId(id) || r.id === id);
  const go = (by: 1 | -1) => {
    const next = rows[at + by];
    if (at >= 0 && next) peekActions.show(next.id);
  };
  const panel = (
    <PeekPanel
      id={id}
      how={how}
      canGo={{ up: at > 0, down: at >= 0 && at < rows.length - 1 }}
      onGo={go}
    />
  );
  // Beside a database that fills the screen it takes its own room. Anywhere else it
  // lies over what is there.
  if (how === "side" && !inPage) return panel;
  return createPortal(
    how === "center" ? <Middle>{panel}</Middle> : panel,
    document.querySelector(".bolster-hq-root") ?? document.body,
  );
}

function Middle({ children }: { children: ReactNode }) {
  return (
    <div className="b-db-peek-over">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close"
        className="absolute inset-0"
        onClick={peekActions.close}
      />
      {children}
    </div>
  );
}

function PeekPanel({
  id,
  how,
  canGo,
  onGo,
}: {
  id: string;
  how: "side" | "center";
  canGo: { up: boolean; down: boolean };
  onGo: (by: 1 | -1) => void;
}) {
  const [real, setReal] = useState(() => (isNew(id) ? null : realId(id)));
  const panel = useRef<HTMLElement>(null);
  const { inPage } = useViewHere();
  useLeavePeek(panel);
  useEffect(() => {
    let left = false;
    setReal(isNew(id) ? null : realId(id));
    void whenReal(id).then((found) => {
      if (left) return;
      if (found) setReal(found);
      else peekActions.close();
    });
    return () => {
      left = true;
    };
  }, [id]);
  useEffect(() => {
    // For the keys below, before someone has clicked into the page.
    if (how === "center") panel.current?.focus();
  }, [how]);

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Row"
      className={cn(
        "b-db-peek",
        how === "center" ? "is-center" : "is-side",
        how === "side" && inPage && "is-over",
      )}
      onKeyDown={(e) => {
        if (e.defaultPrevented) return;
        if (
          e.ctrlKey &&
          e.shiftKey &&
          ["j", "k"].includes(e.key.toLowerCase())
        ) {
          e.preventDefault();
          onGo(e.key.toLowerCase() === "j" ? 1 : -1);
        }
      }}
    >
      <div className="b-db-peek-bar">
        <Tool icon="x" label="Close" onClick={peekActions.close} />
        <Tool
          icon="arrowUp"
          label="Row above"
          disabled={!canGo.up}
          onClick={() => onGo(-1)}
        />
        <Tool
          icon="arrowDown"
          label="Row below"
          disabled={!canGo.down}
          onClick={() => onGo(1)}
        />
        <span className="flex-1" />
        {real && <RowTools id={real} how={how} />}
      </div>
      <div className="min-h-0 flex-1">
        {real ? <RowPage key={real} id={real} /> : <Opening />}
      </div>
    </aside>
  );
}

function RowTools({ id, how }: { id: string; how: "side" | "center" }) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  const { databaseId, readOnly } = useViewHere();
  return (
    <>
      <Tool
        icon="expand"
        label="Open as a full page"
        onClick={() => openFile(id)}
      />
      <DropMenu
        entries={[
          {
            label: how === "side" ? "Show in the middle" : "Show beside",
            icon: how === "side" ? "crop" : "panelRight",
            onSelect: () =>
              peekActions.setHow(how === "side" ? "center" : "side"),
          },
          {
            label: "Copy link",
            icon: "link",
            onSelect: () =>
              navigator.clipboard
                .writeText(fileLink(id))
                .then(() => tellDone("Link copied"), tellProblem),
          },
          ...(readOnly
            ? []
            : [
                "line" as const,
                {
                  label: "Delete",
                  icon: "trash" as const,
                  danger: true,
                  onSelect: () => {
                    peekActions.close();
                    trashRows(databaseId, [id]);
                  },
                },
              ]),
        ]}
      >
        <button type="button" className="b-tool" aria-label="More">
          <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
        </button>
      </DropMenu>
    </>
  );
}

function RowPage({ id }: { id: string }) {
  const file = useFile(id);
  const version = useOpenFile((s) => (s.fileId === id ? s.version : null));
  useAsOpenFile(id);
  if (!file || file.trashedAt)
    return <p className="b-db-empty">Someone deleted this row.</p>;
  return (
    <section className="h-full" aria-label={titleOf(file)}>
      <Suspense fallback={<Opening />}>
        <PageEditor
          key={version?.id ?? ""}
          file={file}
          // The database can be in the trash with all that is in it.
          readOnly={file.trashed || Boolean(version) || !canDo(file, "editor")}
          version={version}
        />
      </Suspense>
    </section>
  );
}

const Opening = () => (
  <div className="grid h-full place-items-center" role="status">
    <FaIcon
      name="refresh"
      spin
      className="h-4 w-4"
      style={{ color: "var(--b-pitch-500)" }}
    />
    <span className="sr-only">Opening</span>
  </div>
);

function Tool({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: FaIconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="b-tool disabled:opacity-40"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <FaIcon name={icon} className="h-3.5 w-3.5" />
    </button>
  );
}
