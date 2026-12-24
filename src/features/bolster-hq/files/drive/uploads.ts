import { create } from "zustand";
import { errorMessage } from "../../workflows/fields";
import { fileApi } from "../api";
import { canDo, type HqFile, titleOf } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { accessAt, type Destination } from "./actions";
import { ask } from "./dialogs";
import type { Brought } from "./dropped";
import { nameThem } from "./names";
import {
  alreadyThere,
  folderCalled,
  type OnSame,
  planUploads,
} from "./uploadPlan";
import { tellProblem } from "./tell";

/** At once. More would slow each other down and hold up everything else. */
const AT_ONCE = 3;
/** The server takes no more in one file. */
const MAX_BYTES = 200 * 1024 * 1024;

export type UploadState = "waiting" | "sending" | "done" | "failed";

export interface UploadItem {
  id: string;
  name: string;
  state: UploadState;
  /** From 0 to 1. Null when it cannot be told. */
  part: number | null;
  problem: string | null;
  /** The file it became. */
  file: HqFile | null;
}

/* Uploads go on while people do other things in HQ, so they are kept here and not
   in the Drive's screen. They stop when the window closes. */
export const useUploads = create<{ items: UploadItem[] }>(() => ({
  items: [],
}));

interface Job {
  send: (
    signal: AbortSignal,
    onProgress: (part: number) => void,
  ) => Promise<HqFile>;
  stop: AbortController;
}
const jobs = new Map<string, Job>();

const change = (id: string, next: Partial<UploadItem>) =>
  useUploads.setState((s) => ({
    items: s.items.map((i) => (i.id === id ? { ...i, ...next } : i)),
  }));

export const isBusy = (items: UploadItem[]) =>
  items.some((i) => i.state === "waiting" || i.state === "sending");

/** Leaving the page would stop what is on its way, so the browser asks first. */
const warn = (e: BeforeUnloadEvent) => e.preventDefault();

function run() {
  const { items } = useUploads.getState();
  window.removeEventListener("beforeunload", warn);
  if (isBusy(items)) window.addEventListener("beforeunload", warn);
  const free = AT_ONCE - items.filter((i) => i.state === "sending").length;
  for (const { id } of items
    .filter((i) => i.state === "waiting")
    .slice(0, Math.max(0, free)))
    void start(id);
}

async function start(id: string) {
  const job = jobs.get(id);
  if (!job) return;
  change(id, { state: "sending", part: null });
  try {
    const file = await job.send(job.stop.signal, (part) =>
      change(id, { part }),
    );
    fileActions.put(file);
    change(id, { state: "done", part: 1, file });
    jobs.delete(id);
  } catch (err) {
    if (!job.stop.signal.aborted)
      change(id, { state: "failed", problem: errorMessage(err) });
  }
  run();
}

function add(entries: { name: string; send: Job["send"] }[]) {
  const items = entries.map(({ name, send }): UploadItem => {
    const id = crypto.randomUUID();
    jobs.set(id, { send, stop: new AbortController() });
    return {
      id,
      name,
      state: "waiting",
      part: null,
      problem: null,
      file: null,
    };
  });
  useUploads.setState((s) => ({
    // Those that are finished make room for the new ones.
    items: [...s.items.filter((i) => i.state !== "done"), ...items],
  }));
  run();
}

/** Stops them all before others may start, so that none of these is sent after all. */
function stop(ids: ReadonlySet<string>) {
  for (const id of ids) {
    jobs.get(id)?.stop.abort();
    jobs.delete(id);
  }
  useUploads.setState((s) => ({
    items: s.items.filter((i) => !ids.has(i.id)),
  }));
  run();
}

export const uploadActions = {
  /** Also takes one that failed off the list. */
  cancel: (id: string) => stop(new Set([id])),
  retry(id: string) {
    change(id, { state: "waiting", problem: null });
    run();
  },
  clear: () => stop(new Set(useUploads.getState().items.map((i) => i.id))),
};

const checked = (file: File) => {
  if (file.size > MAX_BYTES)
    throw new Error("Files can be up to 200 MB. This one is larger");
  return file;
};

const saveOver =
  (file: File, over: HqFile): Job["send"] =>
  async (signal, onProgress) =>
    fileApi.save(
      over.id,
      checked(file),
      { rev: null, upload: true },
      { signal, onProgress },
    );

/** Puts files and folders in a place, with their folders as they were. */
export async function uploadTo(brought: Brought[], to: Destination) {
  const { files } = useFiles.getState();
  const folder = to.parentId ? files[to.parentId] : null;
  if (folder && !canDo(folder, "editor"))
    return tellProblem(
      new Error(`You can look at “${titleOf(folder)}” but not add to it`),
    );
  const found = alreadyThere(brought, files, to.parentId);
  const onSame = found.length ? await askWhatToDo(found) : "both";
  if (!onSame) return;
  const plan = planUploads(brought, files, to.parentId, onSame);

  /* Each folder is made once, when the first file in it goes. */
  const folders = new Map<string, Promise<string | null>>();
  const folderAt = (path: string[]): Promise<string | null> => {
    if (path.length === 0) return Promise.resolve(to.parentId);
    const key = path.join("/");
    const known = folders.get(key);
    if (known) return known;
    const made = folderAt(path.slice(0, -1)).then(async (parentId) => {
      const name = path[path.length - 1];
      const there = folderCalled(useFiles.getState().files, parentId, name);
      if (there) return there.id;
      const file = await fileActions.create({
        kind: "folder",
        title: name,
        parentId,
        access: accessAt({ ...to, parentId }),
      });
      if (path.length === 1) to.onMade?.(file);
      return file.id;
    });
    folders.set(key, made);
    // So that trying again makes it again.
    made.catch(() => folders.delete(key));
    return made;
  };

  await Promise.all(plan.emptyFolders.map(folderAt)).catch(tellProblem);
  add(
    plan.uploads.map(({ file, path, name, over }) => ({
      name,
      send: over
        ? saveOver(file, over)
        : async (signal, onProgress) => {
            const parentId = await folderAt(path);
            const sent = await fileApi.upload(
              checked(file),
              { name, parentId, access: accessAt({ ...to, parentId }) },
              { signal, onProgress },
            );
            if (path.length === 0) to.onMade?.(sent);
            return sent;
          },
    })),
  );
}

/** Replaces what is in a file. Its history keeps what was there. */
export const uploadVersion = (over: HqFile, file: File) =>
  add([{ name: file.name, send: saveOver(file, over) }]);

const askWhatToDo = (found: HqFile[]) =>
  ask({
    title:
      found.length === 1
        ? `${nameThem(found)} is already here`
        : `${nameThem(found)} are already here`,
    text: [],
    choices: [
      {
        id: "version" satisfies OnSame,
        label:
          found.length === 1 ? "Save as a new version" : "Save as new versions",
        help: found.some((f) => f.kind === "page")
          ? "The history keeps what was there. Pages are added as another page."
          : "The history keeps what was there.",
      },
      {
        id: "both" satisfies OnSame,
        label: "Keep both",
        help: "The new one gets a number behind its name.",
      },
      {
        id: "skip" satisfies OnSame,
        label: found.length === 1 ? "Skip it" : "Skip them",
        help: "What is here stays as it is.",
      },
    ],
    confirm: "Upload",
  }) as Promise<OnSame | null>;
