import type { ReactNode } from "react";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Drive } from "./drive/Drive";
import { hasFileServer } from "./api";
import { FileScreen } from "./screen/FileScreen";
import { useFiles } from "./useFiles";

/** Files: one that is open, or the list of them. */
export function FilesView() {
  const id = useBolsterHqStore((s) => s.activeFileId);
  const kind = useFiles((s) => (id ? s.files[id]?.kind : undefined));
  if (!hasFileServer())
    return (
      <Notice
        title="Files need your company's HQ server"
        text="Connect to it in Settings. Files are kept there, so that everyone sees the same ones."
      />
    );
  if (!id || kind === "folder") return <Drive folderId={id} />;
  // Keyed, so nothing of one file is ever shown or saved in another.
  return <FileScreen key={id} fileId={id} />;
}

export function Notice({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  /** What they can do about it. */
  children?: ReactNode;
}) {
  return (
    <div className="h-full grid place-items-center p-6 text-center">
      <div className="max-w-sm space-y-1.5">
        <h1 className="b-h text-xl">{title}</h1>
        {text && (
          <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
            {text}
          </p>
        )}
        {children && <div className="pt-2">{children}</div>}
      </div>
    </div>
  );
}
