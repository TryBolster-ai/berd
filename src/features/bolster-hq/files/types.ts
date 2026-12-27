/* Files as the server describes them to one person. The kinds are the same as in
   server/files/kinds.mjs. */

export type FileKind =
  | "page"
  | "database"
  | "document"
  | "sheet"
  | "slides"
  | "pdf"
  | "image"
  | "video"
  | "audio"
  | "text"
  | "other"
  | "folder";

/** The kinds HQ can make a new one of. */
export type NewFileKind = Extract<
  FileKind,
  "page" | "database" | "document" | "sheet" | "slides" | "folder"
>;

/** From least to most. Only an owner decides who a file is for. */
export const FILE_ROLES = ["viewer", "commenter", "editor", "owner"] as const;
export type FileRole = (typeof FILE_ROLES)[number];
/** What a person can be given. A file has one owner. */
export type GivenRole = Exclude<FileRole, "owner">;

/** Public is the whole company, private only the people added to it. */
export type FileAccess = "public" | "private";

/** External link sharing outside the company: any Google login or fully public. */
export type PublicLinkMode = "google" | "public";

export interface HqFile {
  id: string;
  kind: FileKind;
  /** Empty for one without a name yet. Show it with `titleOf`. */
  title: string;
  ext: string;
  mime: string;
  icon: string | null;
  cover: string | null;
  /** Null at the top, and also when they may not see the folder it is in. */
  parentId: string | null;
  position: number;
  ownerId: string;
  /** Its own setting, or null to follow the folder it is in. */
  access: FileAccess | null;
  /** What everyone in the company may do with it, or null when it is private. */
  everyone: GivenRole | null;
  /** External share link mode outside Bolster ("google" or "public"), or null when off. */
  publicLinkMode?: PublicLinkMode | null;
  /** Unguessable token for `/share/<token>` when `publicLinkMode` is active. */
  publicLinkToken?: string | null;
  /** In a folder, also in one they may not see and which is not named then. */
  isInFolder: boolean;
  /** What this person may do with it. Admins are owners of everything. */
  role: FileRole;
  /** They see it only because they are an admin. Kept out of their own lists. */
  onlyAsAdmin: boolean;
  starredAt: string | null;
  openedAt: string | null;
  props: Record<string, unknown> | null;
  versionId: string | null;
  /** Goes up with every save. Send it along so nobody saves over someone else. */
  rev: number;
  size: number;
  /** Which small picture of it there is, or null. Another one when it looks different.
      Pages, text files and databases need none, see previews/. */
  preview: string | null;
  /** Set for pages that are documents of a company brain. */
  brain: { repoId: string; path: string } | null;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** In the trash, by itself or with the folder it is in. */
  trashed: boolean;
  trashedAt: string | null;
  trashedBy: string | null;
}

export interface FilePeople {
  access: FileAccess | null;
  everyone: GivenRole | null;
  people: { personId: string; role: FileRole }[];
}

export interface ShareChange {
  access?: FileAccess | null;
  everyone?: GivenRole;
  /** Only the people to change. Null takes someone off. */
  people?: Record<string, GivenRole | null>;
  ownerId?: string;
  publicLinkMode?: PublicLinkMode | null;
  rotatePublicLink?: boolean;
}

export interface FileVersion {
  id: string;
  seq: number;
  kind: "create" | "edit" | "upload" | "agent" | "restore" | "template";
  name: string | null;
  authors: string[];
  size: number;
  restoredFrom: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FileEvent {
  id: string;
  kind:
    | "created"
    | "uploaded"
    | "renamed"
    | "moved"
    | "shared"
    | "trashed"
    | "untrashed"
    /** What cells of a row said, and what happened to the columns of a database. */
    | "cells"
    | "columns"
    /** All of a database went back to before a moment. */
    | "putBack";
  userId: string;
  /** The file itself, or one of the rows of a database. */
  fileId: string;
  /** What a row is called now. Only in the history of its database. */
  title?: string;
  detail: Record<string, unknown>;
  createdAt: string;
  /** In the history of a database: whether all of it can go back to before this. */
  canGoBack?: boolean;
}

export interface FileHistory {
  current: string | null;
  versions: FileVersion[];
  events: FileEvent[];
}

export interface FileComment {
  id: string;
  /** The first comment of a thread has its own id here. */
  threadId: string;
  authorId: string;
  body: string;
  /** Where in the file it is, in a form only that kind's editor understands. */
  anchor: unknown;
  createdAt: string;
  editedAt: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

export interface FileHit {
  fileId: string;
  title: string;
  kind: FileKind;
  snippet: string;
}

export interface FileNotice {
  id: string;
  fileId: string;
  kind: "shared" | "mention" | "comment" | "request";
  fromId: string;
  detail: {
    text?: string;
    /** The comment it is about. */
    threadId?: string;
    /** The block of a page someone was mentioned in. */
    blockId?: string;
    message?: string;
    /** They own it from now on. */
    owner?: boolean;
  };
  createdAt: string;
  readAt: string | null;
}

/** What someone asks the agent, as the server takes it. See server/files/agent/chat.mjs. */
export interface AgentRequest {
  message: string;
  selection?: string;
  /** What the file says on screen, for kinds only their editor can read. */
  content?: string;
  /** Other files to read along. */
  files?: string[];
  agentId?: string;
  /** Proposes changes to a page or a document instead of making them. */
  suggest?: boolean;
  /** Takes the place of the last request, which came to nothing. */
  again?: boolean;
}

/** One thing said in the chat beside a file. */
export interface FileChatMessage {
  id: string;
  role: "user" | "agent";
  text: string;
  at: string;
  /** The agent that was asked. Without it, the one for files. */
  agentId?: string;
  /** The start of the text someone had selected when they asked. */
  selection?: string;
  /** Other files that were read along, as ids. */
  files?: string[];
  /** The agent could not do it. `text` says why. */
  failed?: boolean;
  /** They did not wait for the answer. */
  stopped?: boolean;
  /** The changes are suggestions in the page, with this id. */
  suggestion?: string;
  /** The file was changed and this can be taken back. */
  canUndo: boolean;
  undone?: boolean;
  /** Steps for the open editor to carry out, see server/files/agent/operations.mjs. */
  operations?: unknown[] | null;
  applied?: boolean;
  /** What the editor said, one line for each step. */
  result?: string;
  /** It did not come out right, and the next message is the agent's second try. */
  corrected?: boolean;
}

/** What became of the steps of an agent. */
export interface StepsOutcome {
  result: string;
  failed?: boolean;
  /** What the file says now, when the agent should look at it again. */
  content?: string;
}

/** Another tab with the same file open. */
export interface FileVisitor {
  clientId: string;
  userId: string;
  state: string | null;
}

/** What a page with one empty line in it takes up at most. A single letter takes more, and
    a test holds the server's way of writing pages to that. */
const EMPTY_PAGE_SIZE = 150;
/** A page nobody has written in. */
export const isEmptyPage = (file: HqFile) =>
  file.kind === "page" && file.size <= EMPTY_PAGE_SIZE;

/** A picture or file in the text of a page. It is a file in every way, but only shown
    in its page. */
export const isInPage = (file: Pick<HqFile, "props">) =>
  Boolean(file.props?.inPage);

export const titleOf = (file: Pick<HqFile, "title">) =>
  file.title || "Untitled";

export const canDo = (file: Pick<HqFile, "role">, role: FileRole) =>
  FILE_ROLES.indexOf(file.role) >= FILE_ROLES.indexOf(role);
