import type { FaIconName } from "../../components/FaIcon";
import { isTemplate } from "../templates/marker";
import type { HqFile } from "../types";
import {
  allIn,
  type Files,
  inTrash,
  isListed,
  listedIn,
  templateOf,
} from "./tree";

/** The lists of the Drive. */
export type Place =
  | "all"
  | "recent"
  | "shared"
  | "private"
  | "starred"
  | "templates"
  | "trash"
  | "everyone";

export const PLACES: Record<
  Place,
  {
    name: string;
    icon: FaIconName;
    /** Shown when there is nothing in it. */
    empty: { title: string; text: string };
  }
> = {
  all: {
    name: "All files",
    icon: "folder",
    empty: {
      title: "No files yet",
      text: "Drop files or folders here, or make something new. Everyone in the company can open what you put here.",
    },
  },
  recent: {
    name: "Recent",
    icon: "clock",
    empty: {
      title: "Nothing opened yet",
      text: "Files you open show up here, the last one first.",
    },
  },
  shared: {
    name: "Shared with me",
    icon: "users",
    empty: {
      title: "Nothing shared with you",
      text: "Private files that someone adds you to show up here.",
    },
  },
  private: {
    name: "Private",
    icon: "lock",
    empty: {
      title: "No private files",
      text: "Only you can open what you make or drop here, until you share it.",
    },
  },
  starred: {
    name: "Starred",
    icon: "star",
    empty: {
      title: "No starred files",
      text: "Star a file to find it here and in your sidebar. Only you see your stars.",
    },
  },
  templates: {
    name: "Templates",
    icon: "penTool",
    // It has a screen of its own, see templates/TemplatesPlace.tsx.
    empty: { title: "", text: "" },
  },
  trash: {
    name: "Trash",
    icon: "trash",
    empty: {
      title: "The trash is empty",
      text: "Files stay here until someone deletes them forever.",
    },
  },
  everyone: {
    name: "Everyone's files",
    icon: "shield",
    empty: {
      title: "No private files of others",
      text: "Files that are private to other people show up here for admins.",
    },
  },
};

const MOST_RECENT = 200;

/** Without files that are in another one of the list, because opening that shows
    them. */
const outermost = (list: HqFile[]) => {
  const ids = new Set(list.map((f) => f.id));
  return list.filter((f) => !ids.has(f.parentId ?? ""));
};

/** Private to other people. An admin sees them, but not their templates, which are in no
    list of files. */
export const ofOthers = (files: Files) =>
  Object.values(files).filter(
    (f) => f.onlyAsAdmin && !inTrash(files, f) && !templateOf(files, f),
  );

/** One that anything can start from. Those in a database are for its rows, and are
    chosen there. */
export const isCompanyTemplate = (files: Files, file: HqFile) =>
  isTemplate(file) && files[file.parentId ?? ""]?.kind !== "database";

/** All of them that this person may use. */
export const companyTemplates = (files: Files) =>
  Object.values(files).filter(
    (f) => isCompanyTemplate(files, f) && isListed(files, f, f.id),
  );

/**
 * The files a list has, in no order.
 *
 * What an admin sees only as an admin stays in "Everyone's files", so that the
 * private files of a whole company do not bury their own.
 *
 * @param shared files someone added this person to by name
 */
export function filesAt(
  place: Place,
  files: Files,
  { me, shared }: { me: string; shared: ReadonlySet<string> },
): HqFile[] {
  if (place === "all") return listedIn(files, null);
  const all = Object.values(files);
  if (place === "trash")
    return all.filter(
      (f) =>
        f.trashed &&
        !f.onlyAsAdmin &&
        // A folder is one thing in the trash, unless something in it was put
        // there before. What was in a folder that is just deleted for good goes a
        // moment later, and does not show in between.
        (f.trashedAt || !f.parentId || files[f.parentId]?.trashed === false),
    );
  if (place === "everyone") return outermost(ofOthers(files));
  if (place === "templates") return companyTemplates(files);
  const mine = all.filter((f) => isListed(files, f));
  if (place === "starred") return mine.filter((f) => f.starredAt);
  if (place === "recent")
    return mine
      .filter((f) => f.openedAt && f.kind !== "folder")
      .sort((a, b) => (b.openedAt ?? "").localeCompare(a.openedAt ?? ""))
      .slice(0, MOST_RECENT);
  if (place === "private")
    return outermost(
      mine.filter((f) => f.everyone === null && f.ownerId === me),
    );
  return outermost(
    mine.filter(
      (f) => f.ownerId !== me && (f.everyone === null || shared.has(f.id)),
    ),
  );
}

/** What is in a folder. In one that is itself in the trash, or that is an admin's
    to see, everything shows. */
export function filesInFolder(files: Files, folder: HqFile): HqFile[] {
  if (isListed(files, folder)) return listedIn(files, folder.id);
  const all = allIn(files, folder.id);
  return inTrash(files, folder) ? all : all.filter((f) => !f.trashed);
}

/** The list a folder belongs to, which the tabs mark while it is open. */
export function placeOf(files: Files, folder: HqFile): Place {
  if (inTrash(files, folder)) return "trash";
  if (folder.onlyAsAdmin) return "everyone";
  return templateOf(files, folder) ? "templates" : "all";
}
