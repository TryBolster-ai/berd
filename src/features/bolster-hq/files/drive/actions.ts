import { isTauriRuntime } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { fileLink } from "../links";
import { canDo, type HqFile, type NewFileKind, titleOf } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { inBatches } from "./batches";
import { ask } from "./dialogs";
import { cleanName, nameThem } from "./names";
import { shownIn, topOnly } from "./tree";
import { tellDone, tellProblem } from "./tell";
import { undoable } from "./undo";

/** Where new and uploaded files go. */
export interface Destination {
  parentId: string | null;
  /** Only for the person themselves. For the top; a folder decides for itself. */
  onlyMine?: boolean;
  /** Told of everything new right there, so that it can be put in "Stuff" too. */
  onMade?: (file: HqFile) => void;
}

/** What to send for it. Nothing for a file that is as open as its folder. */
export const accessAt = ({ parentId, onlyMine }: Destination) =>
  !parentId && onlyMine ? "private" : undefined;

/** Does something to each file and tells the first thing that went wrong. Gives
    the files that worked. */
export async function each(
  files: HqFile[],
  doing: string,
  work: (file: HqFile) => Promise<unknown>,
): Promise<HqFile[]> {
  const results = await inBatches(files, doing, work);
  const refused = results.find((r) => r.status === "rejected");
  if (refused) tellProblem(refused.reason);
  return files.filter((_, i) => results[i]?.status === "fulfilled");
}

export async function renameFile(file: HqFile, typed: string) {
  const title = cleanName(typed, file);
  // An empty name would leave a file nobody can point to.
  if (!title || title === file.title) return;
  await undoable(
    each([file], "Renaming", () => fileActions.update(file.id, { title })),
    () => fileActions.update(file.id, { title: file.title }),
  );
}

export async function trashFiles(chosen: HqFile[]) {
  const files = topOnly(useFiles.getState().files, chosen).filter(
    (f) => canDo(f, "editor") && !f.trashed,
  );
  if (files.length === 0) return;
  const { activeFileId, openFile, view } = useBolsterHqStore.getState();
  // An open folder that goes takes the person up one, and not into the trash.
  const open = files.find((f) => f.id === activeFileId);
  if (open && view === "file") openFile(open.parentId);
  await undoable(
    each(files, "Moving files to the trash", (f) => fileActions.trash(f.id)),
    (done) => each(done, "Restoring files", (f) => fileActions.untrash(f.id)),
    (done) => `${nameThem(done)} moved to the trash`,
  );
}

/** Folders first. Something that was put in the trash before its folder goes back in
    that folder, and it would go to the top while the folder is still in the trash.
    Undoing it goes the other way round. */
export async function restoreFiles(chosen: HqFile[]) {
  const outer = topOnly(useFiles.getState().files, chosen);
  const inner = chosen.filter((f) => !outer.includes(f));
  const restore = (files: HqFile[]) =>
    each(files, "Restoring files", (f) => fileActions.untrash(f.id));
  const trash = (files: HqFile[]) =>
    each(files, "Moving files to the trash", (f) => fileActions.trash(f.id));
  await undoable(
    restore(outer).then(async (done) => [...done, ...(await restore(inner))]),
    async (done) => {
      await trash(done.filter((f) => inner.includes(f)));
      await trash(done.filter((f) => outer.includes(f)));
    },
    (done) => `${nameThem(done)} restored`,
  );
}

/** For good, so it always asks. */
export async function deleteForever(chosen: HqFile[]) {
  // What is in a folder goes with it, and is not there any more to delete itself.
  const files = topOnly(useFiles.getState().files, chosen);
  if (files.length === 0) return;
  const they = files.length === 1 ? "It" : "They";
  const yes = await ask({
    title: `Delete ${nameThem(chosen)} forever?`,
    text: [
      `${they} will be gone for everyone, with all earlier versions${files.some((f) => f.kind === "folder") ? " and everything inside" : ""}. This cannot be undone.`,
    ],
    confirm: "Delete forever",
    danger: true,
  });
  if (!yes) return;
  const done = await each(files, "Deleting files", (f) =>
    fileActions.remove(f.id),
  );
  if (done.length)
    tellDone(
      `${nameThem(done.length === files.length ? chosen : done)} deleted`,
    );
}

export const starFiles = (files: HqFile[], on: boolean) =>
  each(files, on ? "Adding stars" : "Removing stars", (f) =>
    fileActions.star(f.id, on),
  );

/** Copies into the same folder are called "Copy of", others keep their name.

    @param to where they go. Left out for beside the first ones. */
export async function copyFiles(chosen: HqFile[], to?: Destination) {
  const { files } = useFiles.getState();
  // A folder brings along what is in it.
  const outer = topOnly(files, chosen);
  const copy = async () => {
    const made: HqFile[] = [];
    await each(outer, "Copying files", async (f) => {
      // At the top when the first one is in a folder they may not see.
      const beside = shownIn(files, f.id);
      const parentId = to ? to.parentId : beside;
      const file = await fileActions.copy(
        f.id,
        parentId === beside ? { parentId } : { parentId, title: f.title },
      );
      made.push(file);
      // Pasted among the private files, it is meant to be one of them.
      const access = to && accessAt(to);
      if (access && file.everyone)
        await fileApi
          .share(file.id, { access })
          .then(() => fileActions.put({ ...file, access, everyone: null }));
    });
    return made;
  };
  return undoable(
    copy(),
    (made) => each(made, "Removing copies", (f) => fileActions.trash(f.id)),
    () => `Copied ${nameThem(outer)}`,
  );
}

export async function copyLinks(files: HqFile[]) {
  try {
    await navigator.clipboard.writeText(
      files.map((f) => fileLink(f.id)).join("\n"),
    );
    tellDone(files.length === 1 ? "Link copied" : "Links copied");
  } catch {
    tellProblem(new Error("The link could not be copied"));
  }
}

/** The Mac and Windows app has one window and no tabs. */
export const hasTabs = () => !isTauriRuntime();
export const openInNewTab = (file: HqFile) => {
  window.open(fileLink(file.id), "_blank", "noopener");
};

/** Makes something new and opens it. A folder is given back instead, for the list
    to ask for its name in place.
    @param props what HQ remembers of it, such as that it is a template */
export async function makeNew(
  kind: NewFileKind,
  to: Destination,
  props?: Record<string, unknown>,
): Promise<HqFile | null> {
  try {
    const file = await fileActions.create({
      kind,
      title: kind === "folder" ? "New folder" : "",
      parentId: to.parentId,
      access: accessAt(to),
      props,
    });
    to.onMade?.(file);
    if (kind !== "folder") useBolsterHqStore.getState().openFile(file.id);
    return file;
  } catch (err) {
    tellProblem(err);
    return null;
  }
}

export const describeFile = (file: HqFile) => `Actions for ${titleOf(file)}`;
