import {
  Component,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { EDITORS } from "../editors/registry";
import { FileIcon } from "../FileIcon";
import { DownloadCard } from "../screen/DownloadCard";
import { openFileActions } from "../screen/useOpenFile";
import { type FileKind, type HqFile, titleOf } from "../types";
import { useFiles } from "../useFiles";
import { openDialog, useFileDialog } from "./dialogs";
import { sizeOf } from "./fileFacts";
import { only } from "./selection";
import { tellProblem } from "./tell";
import { driveActions } from "./useDrive";
import { downloadFiles } from "./zip";

/** Looked at with the editor that opens them, which cannot change anything here.
    Office files are left out: their editor takes longer to start than a glance is
    worth. */
const SHOWN = new Set<FileKind>([
  "page",
  "image",
  "pdf",
  "text",
  "video",
  "audio",
]);

/** A large look at the selected file, without leaving the list. Arrows go on to the
    next one, and Space or Esc closes it. */
export function Preview({
  files,
  fileId,
}: {
  files: HqFile[];
  fileId: string;
}) {
  const all = useFiles((s) => s.files);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const panel = useRef<HTMLDivElement>(null);
  const at = files.findIndex((f) => f.id === fileId);
  const file = files[at];
  const close = () => driveActions.preview(false);
  const go = (by: number) => {
    const next = files[at + by];
    if (next) driveActions.select(only(next.id));
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const target = e.target as HTMLElement;
    // The sharing dialog lies over this one, and its keys are its own.
    if (useFileDialog.getState().dialog) return;
    if (target.closest("input, textarea, [role=menu]")) return;
    // Someone who clicked into a long text scrolls it with these.
    const reading = target.closest("[data-preview-content]");
    if (e.key === "Escape" || (e.key === " " && !target.closest("button")))
      close();
    else if (e.key === "ArrowRight" || (e.key === "ArrowDown" && !reading))
      go(1);
    else if (e.key === "ArrowLeft" || (e.key === "ArrowUp" && !reading)) go(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    // Before the viewer inside, which may want the arrows too.
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.();
      // What the viewer said about itself is not for the next file that opens.
      openFileActions.reset(null);
    };
  }, []);

  if (!file) return null;
  const Viewer =
    file.kind !== "folder" && SHOWN.has(file.kind) ? EDITORS[file.kind] : null;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${titleOf(file)}`}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col outline-none [box-shadow:none]"
      style={{ background: "var(--b-page)" }}
    >
      <header
        className="shrink-0 flex items-center gap-2 px-3 py-2"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <TopButton icon="x" label="Close the preview" onClick={close} />
        <FileIcon file={file} />
        <h1
          className="text-sm font-medium truncate"
          style={{ color: "var(--b-pitch)" }}
        >
          {titleOf(file)}
          {file.ext && file.kind !== "page" ? `.${file.ext}` : ""}
        </h1>
        <span
          className="text-xs whitespace-nowrap"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {at + 1} of {files.length}
        </span>
        <div className="flex-1" />
        {file.kind !== "folder" && (
          <TopButton
            icon="download"
            label="Download"
            onClick={() => void downloadFiles([file]).catch(tellProblem)}
          />
        )}
        {!file.trashed && (
          <TopButton
            icon="userPlus"
            label="Share"
            onClick={() => openDialog({ kind: "share", fileId: file.id })}
          />
        )}
        <button
          type="button"
          className="b-btn b-btn-bolster shrink-0"
          onClick={() => {
            close();
            openFile(file.id);
          }}
        >
          Open
        </button>
      </header>
      <div className="flex-1 min-h-0 relative">
        <div data-preview-content className="h-full overflow-auto b-scroll">
          {Viewer ? (
            <Fallback key={file.id} file={file}>
              <Suspense fallback={<Opening />}>
                <Viewer file={file} readOnly version={null} />
              </Suspense>
            </Fallback>
          ) : file.kind === "folder" || file.kind === "database" ? (
            <div className="h-full grid place-items-center p-6 text-center">
              <div className="space-y-2">
                <FileIcon file={file} className="w-14 h-14 text-5xl" />
                <p className="b-h text-xl">{titleOf(file)}</p>
                <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
                  {sizeOf(all, file)}
                </p>
              </div>
            </div>
          ) : (
            <DownloadCard file={file} />
          )}
        </div>
        <Side
          icon="arrowLeft"
          label="Previous file"
          at="left-3"
          hidden={at === 0}
          onClick={() => go(-1)}
        />
        <Side
          icon="arrowRight"
          label="Next file"
          at="right-3"
          hidden={at === files.length - 1}
          onClick={() => go(1)}
        />
      </div>
    </div>
  );
}

function TopButton({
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
      title={label}
      aria-label={label}
      onClick={onClick}
      className="p-2 rounded-(--b-radius) b-hover-btn shrink-0"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name={icon} className="w-4 h-4" />
    </button>
  );
}

function Side({
  icon,
  label,
  at,
  hidden,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  at: string;
  hidden: boolean;
  onClick: () => void;
}) {
  if (hidden) return null;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`absolute top-1/2 -translate-y-1/2 ${at} w-10 h-10 grid place-items-center rounded-full b-card b-hover-btn`}
      style={{ color: "var(--b-pitch)" }}
    >
      <FaIcon name={icon} className="w-4 h-4" />
    </button>
  );
}

function Opening() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    // Most files are there sooner, and a flash of this would only distract.
    const timer = setTimeout(() => setLate(true), 250);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="h-full grid place-items-center" role="status">
      {late && (
        <FaIcon
          name="refresh"
          spin
          className="w-5 h-5"
          style={{ color: "var(--b-pitch-500)" }}
        />
      )}
      <span className="sr-only">Opening</span>
    </div>
  );
}

/** A file that breaks its viewer can still be downloaded. */
class Fallback extends Component<
  { file: HqFile; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <DownloadCard file={this.props.file} reason="broken" />
    ) : (
      this.props.children
    );
  }
}
