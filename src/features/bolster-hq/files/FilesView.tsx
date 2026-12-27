import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { AlsoItem } from "./drive/AlsoItems";
import { Drive } from "./drive/Drive";
import { hasFileServer } from "./api";
import { FileScreen } from "./screen/FileScreen";
import { Notice } from "./ui/Notice";
import { useFiles } from "./useFiles";

/** Files: one that is open, or the list of them.
    @param also see `Drive` */
export function FilesView({ also }: { also?: AlsoItem[] }) {
  const id = useBolsterHqStore((s) => s.activeFileId);
  const kind = useFiles((s) => (id ? s.files[id]?.kind : undefined));
  if (!hasFileServer())
    return (
      <Notice
        title="Files need your company's HQ server"
        text="Connect to it in Settings. Files are kept there, so that everyone sees the same ones."
      />
    );
  if (!id || kind === "folder") return <Drive folderId={id} also={also} />;
  // Keyed, so nothing of one file is ever shown or saved in another.
  return <FileScreen key={id} fileId={id} />;
}
