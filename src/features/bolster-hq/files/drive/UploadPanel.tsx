import { memo, useEffect, useRef, useState } from "react";
import { Bar } from "../ui/Bar";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { FileIcon } from "../FileIcon";
import { isBusy, type UploadItem, uploadActions, useUploads } from "./uploads";

/** When all went well there is nothing left to do here, so it goes by itself. */
const STAYS_MS = 6_000;

const count = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

function headline(items: UploadItem[]) {
  const failed = items.filter((i) => i.state === "failed").length;
  if (isBusy(items)) {
    const done = items.filter((i) => i.state === "done").length;
    return `Uploading ${done + 1} of ${items.length}`;
  }
  return failed
    ? `${count(failed)} not uploaded`
    : `${count(items.length)} uploaded`;
}

/** How each upload is doing, in a corner, whatever else is on the screen. */
export function UploadPanel() {
  const items = useUploads((s) => s.items);
  const [open, setOpen] = useState(true);
  const [held, setHeld] = useState(false);
  const failed = items.filter((i) => i.state === "failed");
  const settled =
    items.length > 0 && !isBusy(items) && failed.length === 0 && !held;
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(uploadActions.clear, STAYS_MS);
    return () => clearTimeout(timer);
  }, [settled]);
  const list = useRef<HTMLUListElement>(null);
  const current = items.find((i) => i.state === "sending")?.id;
  useEffect(() => {
    // Follows the one on its way, unless someone is reading the list.
    const row = current && !held ? document.getElementById(current) : null;
    if (row && list.current)
      list.current.scrollTop = row.offsetTop - row.offsetHeight;
  }, [current, held]);
  if (items.length === 0) return null;
  const busy = isBusy(items);
  return (
    <section
      aria-label="Uploads"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className="fixed z-40 bottom-3 right-3 left-3 sm:left-auto sm:w-88 b-card overflow-hidden text-sm"
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      <div className="flex items-center gap-1 pl-4 pr-2 py-2">
        <h2 role="status" className="b-h text-base flex-1 truncate">
          {headline(items)}
        </h2>
        {failed.length > 1 && !busy && (
          <button
            type="button"
            className="b-btn b-btn-ghost"
            onClick={() => {
              for (const { id } of failed) uploadActions.retry(id);
            }}
          >
            Try all again
          </button>
        )}
        <PanelButton
          icon="chevronDown"
          label={open ? "Hide the list" : "Show the list"}
          turned={!open}
          onClick={() => setOpen(!open)}
        />
        <PanelButton
          icon="x"
          label={busy ? "Cancel all uploads" : "Close"}
          onClick={uploadActions.clear}
        />
      </div>
      {open && (
        <ul
          ref={list}
          className="relative max-h-64 overflow-y-auto b-scroll pb-1.5"
          style={{ borderTop: "1px solid var(--b-line-card)" }}
        >
          {items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PanelButton({
  icon,
  label,
  turned = false,
  onClick,
}: {
  icon: "chevronDown" | "x" | "refresh";
  label: string;
  turned?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="shrink-0 p-1.5 rounded-(--b-radius) b-hover-btn"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon
        name={icon}
        className={`w-3.5 h-3.5 transition-transform ${turned ? "rotate-180" : ""}`}
      />
    </button>
  );
}

/** Drawn again only when its own upload gets further. A folder can have thousands of
    files, and drawing them all for each step of one froze the page. */
const Row = memo(function Row({ item }: { item: UploadItem }) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  const { id, name, state, part, problem, file } = item;
  return (
    <li
      id={id}
      className="relative flex items-center gap-2.5 pl-4 pr-2 min-h-10"
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 40px" }}
    >
      {file ? (
        <FileIcon file={file} />
      ) : (
        <FaIcon
          name={state === "failed" ? "warning" : "upload"}
          className="w-4 h-4 shrink-0"
          style={{
            color:
              state === "failed" ? "var(--b-danger-ink)" : "var(--b-pitch-500)",
          }}
        />
      )}
      <div className="flex-1 min-w-0 py-1">
        {file ? (
          <button
            type="button"
            onClick={() => openFile(file.id)}
            className="block max-w-full truncate hover:underline"
            style={{ color: "var(--b-pitch)" }}
          >
            {name}
          </button>
        ) : (
          <span className="block truncate" style={{ color: "var(--b-pitch)" }}>
            {name}
          </span>
        )}
        {problem && (
          <span
            className="block text-xs"
            style={{ color: "var(--b-danger-ink)" }}
          >
            {problem}
          </span>
        )}
        {state === "sending" && <Bar name={name} part={part} />}
      </div>
      {state === "failed" && (
        <PanelButton
          icon="refresh"
          label={`Try ${name} again`}
          onClick={() => uploadActions.retry(id)}
        />
      )}
      {state === "done" ? (
        <FaIcon
          name="check"
          className="w-3.5 h-3.5 mr-1.5 shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        />
      ) : (
        <PanelButton
          icon="x"
          label={state === "failed" ? `Remove ${name}` : `Cancel ${name}`}
          onClick={() => uploadActions.cancel(id)}
        />
      )}
    </li>
  );
});
