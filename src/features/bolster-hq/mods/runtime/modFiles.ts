import { type Files, inTrash, templateOf } from "../../files/drive/tree";
import { useOpenFile } from "../../files/screen/useOpenFile";
import type { HqFile } from "../../files/types";
import { fileOf, useFiles } from "../../files/useFiles";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { RunningMod } from "../types";
import { modServer } from "../useMods";

/**
 * Whether a mod may use a file. The server follows the same rule, and says why it is
 * what it is, in server/files/forMods.mjs: what is open to everyone, what its own author
 * may see while they are looking, never what someone sees only as an admin, and nothing
 * in the trash.
 */
export const mayUse = (mod: RunningMod, file: HqFile) =>
  !inTrash(useFiles.getState().files, file) &&
  (file.everyone !== null || (mod.isAuthor && !file.onlyAsAdmin));

/** What mods call a file: where it is in the company brain, which was the only place for
    files when the first mods were made, and the id of any other. */
export const pathOf = (file: HqFile) => file.brain?.path ?? file.id;

const inBrain = new WeakMap<Files, Map<string, HqFile[]>>();

/** Every file with that path. Two company brains can have one each. */
function named(path: string): HqFile[] {
  const { files } = useFiles.getState();
  let byPath = inBrain.get(files);
  if (!byPath) {
    byPath = new Map();
    for (const file of Object.values(files))
      if (file.brain)
        byPath.set(file.brain.path, [
          ...(byPath.get(file.brain.path) ?? []),
          file,
        ]);
    inBrain.set(files, byPath);
  }
  const file = fileOf(path);
  return [...(file ? [file] : []), ...(byPath.get(path) ?? [])];
}

/** The file a mod means, or undefined when there is none that it may use. */
export const fileFor = (mod: RunningMod, path: unknown) =>
  named(String(path ?? "")).find((f) => f.kind !== "folder" && mayUse(mod, f));

/** Whether a mod may hear that this file is open. With two of the same path it has to
    be allowed both, because a path does not say which one it is. */
export const mayHearOf = (mod: RunningMod, path: string) => {
  const files = named(path);
  return files.length > 0 && files.every((f) => mayUse(mod, f));
};

/**
 * Whether a mod may see the files on screen now. The one that is open can have another
 * beside it, such as a row of a database.
 *
 * Beside a file that is open to everyone can also be the person's own chat with an
 * agent, which nobody else ever sees. That is as private as a direct message.
 */
export const seesOpenFiles = (mod: RunningMod) => {
  const { view, activeFileId } = useBolsterHqStore.getState();
  const { fileId, panel } = useOpenFile.getState();
  if (fileId && panel === "agent" && !mod.isAuthor) return false;
  return [view === "file" && activeFileId, fileId].every((id) => {
    if (!id) return true;
    const file = fileOf(id);
    return Boolean(file && mayUse(mod, file));
  });
};

interface ModFile {
  path: string;
  title: string;
  kind: string;
  summary: string;
  updated: string;
}

const describe = (file: HqFile) => ({
  path: pathOf(file),
  title: file.title || "Untitled",
  kind: file.kind,
  updated: file.updatedAt.slice(0, 10),
});

/** The last lists, because every change in HQ asks for them again and there can be
    thousands of files. */
let made: { from: unknown[]; lists: Map<boolean, ModFile[]> } | null = null;

/** Every file a mod may use, the last changed first. Folders, templates and the rows of
    databases are left out. `summary` is what a page in the company brain says. */
export function listFiles(mod: RunningMod): ModFile[] {
  const { files } = useFiles.getState();
  const { brainDocs } = useBolsterHqStore.getState();
  if (made?.from[0] !== files || made.from[1] !== brainDocs)
    made = { from: [files, brainDocs], lists: new Map() };
  const had = made.lists.get(mod.isAuthor);
  if (had) return had;
  const said = new Map(
    Object.values(brainDocs).map((d) => [`${d.repoId}\n${d.path}`, d.summary]),
  );
  const list = Object.values(files)
    .filter(
      (f) =>
        f.kind !== "folder" &&
        files[f.parentId ?? ""]?.kind !== "database" &&
        !templateOf(files, f) &&
        mayUse(mod, f),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((f) => ({
      ...describe(f),
      summary:
        (f.brain && said.get(`${f.brain.repoId}\n${f.brain.path}`)) ?? "",
    }));
  made.lists.set(mod.isAuthor, list);
  return list;
}

type Read = ReturnType<typeof modServer.files.read>;
const reads = new WeakMap<
  RunningMod,
  Map<string, { of: string; text: Read }>
>();

/** What changes when the text of a file does. A database is what is in its rows. */
const stampOf = (file: HqFile) => {
  const { files } = useFiles.getState();
  const rows =
    file.kind === "database"
      ? Object.values(files).filter((f) => f.parentId === file.id && !f.trashed)
      : [];
  return [file, ...rows].map((f) => `${f.id}:${f.rev}:${f.updatedAt}`).join();
};

/**
 * A file with its text, from the server. It is asked for again only after the file
 * changed, because a mod that watches a file asks after every change in HQ.
 */
export async function readFile(mod: RunningMod, path: unknown) {
  const file = fileFor(mod, path);
  if (!file) return null;
  const kept = reads.get(mod) ?? new Map<string, { of: string; text: Read }>();
  reads.set(mod, kept);
  const of = stampOf(file);
  const had = kept.get(file.id);
  if (had?.of === of) return had.text;
  const text = modServer.files.read(mod, pathOf(file));
  kept.set(file.id, { of, text });
  // One that failed is asked for again next time.
  text.catch(() => {
    if (kept.get(file.id)?.text === text) kept.delete(file.id);
  });
  return text;
}
