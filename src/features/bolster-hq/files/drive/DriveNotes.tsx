import type { ReactNode } from "react";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { canDo, type HqFile } from "../types";
import { deleteForever, restoreFiles } from "./actions";
import { usePersonName } from "./fileFacts";
import type { Place } from "./places";

function Note({
  icon,
  children,
  action,
}: {
  icon: FaIconName;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="note"
      className="flex items-center gap-2.5 min-h-9 px-3 py-1.5 rounded-(--b-radius) text-sm"
      style={{ background: "var(--b-cement-200)", color: "var(--b-pitch-700)" }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1">{children}</span>
      {action}
    </div>
  );
}

/** Tells an admin that they are looking at something its owner did not share with
    them. Nothing for anyone else. */
export function AdminNote({ file }: { file: HqFile }) {
  const nameOf = usePersonName();
  if (!file.onlyAsAdmin) return null;
  return (
    <Note icon="shield">
      {nameOf(file.ownerId)} has not shared this with you. You can open it
      because you are an admin.
    </Note>
  );
}

/** What someone should know about the list they are looking at. */
export function DriveNotes({
  place,
  folder,
  files,
}: {
  place: Place;
  folder: HqFile | null;
  files: HqFile[];
}) {
  if (folder?.onlyAsAdmin) return <AdminNote file={folder} />;
  if (place === "everyone")
    return (
      <Note icon="shield">
        These are private to other people. You see them because you are an
        admin.
      </Note>
    );
  if (place !== "trash") return null;
  if (folder)
    return (
      <Note
        icon="trash"
        action={
          canDo(folder, "editor") && (
            <button
              type="button"
              className="b-btn b-btn-secondary"
              onClick={() => void restoreFiles([folder])}
            >
              Restore
            </button>
          )
        }
      >
        This folder is in the trash.
      </Note>
    );
  const mine = files.filter((f) => canDo(f, "owner"));
  if (mine.length === 0) return null;
  return (
    <Note
      icon="trash"
      action={
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => void deleteForever(mine)}
        >
          Empty the trash
        </button>
      }
    >
      Restore a file to put it back where it was.
    </Note>
  );
}
