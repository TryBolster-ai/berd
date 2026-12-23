import {
  Component,
  type ReactNode,
  Suspense,
  useEffect,
  useState,
} from "react";
import { FaIcon } from "../../components/FaIcon";
import { ModSlot } from "../../mods/ModSlot";
import { pathOf } from "../../mods/runtime/modFiles";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { AdminNote } from "../drive/DriveNotes";
import { EDITORS, EditorNotLoaded } from "../editors/registry";
import { TemplateNote } from "../templates/TemplateNote";
import { Loading } from "../ui/Loading";
import { Notice } from "../ui/Notice";
import { useAgentHere } from "../panels/agent/useAgentHere";
import { RequestAccess } from "../panels/RequestAccess";
import { ShareDialog } from "../panels/ShareDialog";
import {
  canDo,
  type FileVersion,
  type HqFile,
  isEmptyPage,
  titleOf,
} from "../types";
import { fileActions, useFile, useFiles } from "../useFiles";
import { DownloadCard } from "./DownloadCard";
import { FileHeader } from "./FileHeader";
import { FilePanel } from "./FilePanel";
import { joinFile } from "./presence";
import { useScrollPlace } from "./scrollPlaces";
import { openFileActions, useOpenFile } from "./useOpenFile";

/** One open file: its header, the editor for its kind and the panel beside it. */
export function FileScreen({ fileId }: { fileId: string }) {
  const file = useFile(fileId);
  const loaded = useFiles((s) => s.loaded);
  const problem = useFiles((s) => s.problem);
  if (file) return <OpenFile file={file} />;
  if (!loaded)
    return problem ? (
      <Notice title="Files could not be loaded" text={problem} />
    ) : (
      <Loading />
    );
  // The same for a file that was never there, so a link gives nothing away.
  return <RequestAccess fileId={fileId} />;
}

function OpenFile({ file }: { file: HqFile }) {
  const { id } = file;
  useAgentHere(file);
  const scrollPlace = useScrollPlace(id);
  const [sharing, setSharing] = useState(false);
  // A row opened beside this database is the open file as long as it is there, and an
  // earlier version is one of that.
  const version = useOpenFile((s) =>
    (s.fileId ?? id) === id ? s.version : null,
  );
  const Editor = file.kind === "folder" ? null : EDITORS[file.kind];

  useEffect(() => {
    openFileActions.reset(id);
    void fileActions.opened(id).catch(() => {});
    const leave = joinFile(id);
    return () => {
      leave();
      openFileActions.reset(null);
    };
  }, [id]);

  return (
    <div className="h-full flex flex-col min-h-0">
      <FileHeader file={file} onShare={() => setSharing(true)} />
      {file.trashed && <InTrash file={file} />}
      <TemplateNote file={file} />
      {file.onlyAsAdmin && (
        <div className="px-3 pt-2">
          <AdminNote file={file} />
        </div>
      )}
      <div className="flex-1 min-h-0 flex max-md:flex-col relative">
        <div {...scrollPlace} className="flex-1 min-w-0 min-h-0">
          <Guard key={`${id}:${version?.id ?? ""}`} file={file}>
            <Suspense fallback={<Loading />}>
              {Editor ? (
                <WithMods file={file} version={version}>
                  <Editor
                    file={file}
                    version={version}
                    readOnly={
                      file.trashed || Boolean(version) || !canDo(file, "editor")
                    }
                  />
                </WithMods>
              ) : (
                <DownloadCard file={file} />
              )}
            </Suspense>
          </Guard>
        </div>
        <FilePanel file={file} />
      </div>
      {sharing && <ShareDialog file={file} onClose={() => setSharing(false)} />}
    </div>
  );
}

/**
 * An open page with what mods add to it.
 *
 * Only for pages, because that is what mods for this spot were made for. Not for an
 * earlier version, which is there to compare with. And not for a page that had nothing
 * in it when it was opened: a mod can stand in for the page, and a new one could then
 * never be written.
 */
function WithMods({
  file,
  version,
  children,
}: {
  file: HqFile;
  version: FileVersion | null;
  children: ReactNode;
}) {
  // Decided once, so that nothing moves while someone writes the first words.
  const [wasEmpty] = useState(() => isEmptyPage(file));
  if (file.kind !== "page" || version || wasEmpty) return children;
  return (
    // The page scrolls by itself in the room that is left. With so much above or under
    // it that none is left, all of it scrolls.
    <div className="h-full overflow-y-auto b-scroll flex flex-col">
      <ModSlot name="file.page" props={{ filePath: pathOf(file) }}>
        <div className="flex-1 min-h-80">{children}</div>
      </ModSlot>
    </div>
  );
}

function InTrash({ file }: { file: HqFile }) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div
      role="status"
      className="flex items-center gap-3 px-4 py-2 text-sm"
      style={{
        background: "var(--b-orange-100)",
        color: "var(--b-orange-900)",
      }}
    >
      <FaIcon name="trash" className="w-4 h-4" />
      <span className="flex-1">
        {problem ?? `${titleOf(file)} is in the trash.`}
      </span>
      {canDo(file, "editor") && (
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() =>
            fileActions.untrash(file.id).then(
              () => openFile(file.id),
              (err: Error) => setProblem(err.message),
            )
          }
        >
          Restore
        </button>
      )}
    </div>
  );
}

/** A file that breaks its editor can still be downloaded, and the rest of HQ goes
    on working. */
class Guard extends Component<
  { file: HqFile; children: ReactNode },
  { err: Error | null }
> {
  state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidCatch(err: Error) {
    console.error("[files]", err);
  }
  render() {
    const { err } = this.state;
    return err ? (
      <DownloadCard
        file={this.props.file}
        reason={err instanceof EditorNotLoaded ? "notLoaded" : "broken"}
      />
    ) : (
      this.props.children
    );
  }
}
