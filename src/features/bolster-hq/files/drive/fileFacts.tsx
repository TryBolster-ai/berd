import { MiniPersonAvatar } from "../../components/DollArtwork";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { KIND_LOOKS, sizeText } from "../kinds";
import type { HqFile } from "../types";
import { filesInFolder } from "./places";
import type { Moment } from "./sorting";
import type { Files } from "./tree";
import { fullDate, shortDate } from "./when";

/** Someone's name as people here say it: "me", or their first name in a tight
    place. */
export function usePersonName() {
  const people = useBolsterHqStore((s) => s.people);
  const me = useBolsterHqStore((s) => s.currentUserId);
  return (id: string, short = false) => {
    if (id === me) return "me";
    const name = people.find((p) => p.id === id)?.name ?? "Someone who left";
    return short && people.some((p) => p.id === id) ? name.split(" ")[0] : name;
  };
}

export function Owner({ file }: { file: HqFile }) {
  const nameOf = usePersonName();
  const person = useBolsterHqStore((s) =>
    s.people.find((p) => p.id === file.ownerId),
  );
  return (
    <span className="flex items-center gap-2 min-w-0">
      {person && (
        <MiniPersonAvatar person={person} size={20} showOnlineDot={false} />
      )}
      <span className="truncate">{nameOf(file.ownerId)}</span>
    </span>
  );
}

/** When it was changed last and by whom, or the other date the list is about. */
export function When({ file, moment }: { file: HqFile; moment: Moment }) {
  const nameOf = usePersonName();
  const { at, by } = {
    changed: { at: file.updatedAt, by: file.updatedBy },
    opened: { at: file.openedAt ?? file.updatedAt, by: null },
    // What is inside a folder went with it and has no date of its own.
    trashed: { at: file.trashedAt ?? file.updatedAt, by: file.trashedBy },
  }[moment];
  return (
    <span className="truncate" title={fullDate(at)}>
      {shortDate(at)}
      {by && (
        <span style={{ color: "var(--b-pitch-500)" }}> {nameOf(by, true)}</span>
      )}
    </span>
  );
}

/** How large it is. A folder says how much is in it, and a page has no size that
    means anything to people. */
export function sizeOf(files: Files, file: HqFile): string {
  if (file.kind === "folder" || file.kind === "database") {
    const n = filesInFolder(files, file).length;
    return n === 0 ? "Empty" : `${n} ${n === 1 ? "item" : "items"}`;
  }
  return file.kind === "page" ? "–" : sizeText(file.size);
}

export const kindName = (file: HqFile) =>
  file.kind === "other" && file.ext
    ? `${file.ext.toUpperCase()} file`
    : KIND_LOOKS[file.kind].name;
