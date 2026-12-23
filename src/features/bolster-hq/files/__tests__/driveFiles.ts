import type { HqFile } from "../types";

/** A file for the tests of the Drive: a page of Ben's that everyone may edit. */
export const fileWith = (change: Partial<HqFile> & { id: string }): HqFile => ({
  kind: "page",
  title: change.id,
  ext: "",
  mime: "",
  icon: null,
  cover: null,
  parentId: null,
  position: 1,
  ownerId: "ben",
  access: null,
  everyone: "editor",
  isInFolder: false,
  role: "editor",
  onlyAsAdmin: false,
  starredAt: null,
  openedAt: null,
  props: null,
  versionId: null,
  rev: 1,
  size: 0,
  preview: null,
  brain: null,
  createdBy: "ben",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedBy: "ben",
  updatedAt: "2026-12-01T10:00:00.000Z",
  trashed: false,
  trashedAt: null,
  trashedBy: null,
  ...change,
});

export const byId = (...files: HqFile[]): Record<string, HqFile> =>
  Object.fromEntries(files.map((f) => [f.id, f]));

export const ids = (files: HqFile[]) => files.map((f) => f.id);
