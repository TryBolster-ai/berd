import { create } from "zustand";
import { HqServerError } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { fileApi, hasFileServer, type FileChange, type NewFile } from "./api";
import { type FileNotice, type HqFile, isInPage } from "./types";

interface FilesState {
  /** Everything this person may see, the trash included. */
  files: Record<string, HqFile>;
  /** Pictures and files in the text of pages. Kept apart, so that no list of files
      has to remember to leave them out. */
  inPage: Record<string, HqFile>;
  /** False until the first list has arrived, so nothing says "no files" early. */
  loaded: boolean;
  problem: string | null;
  notices: FileNotice[];
  refresh: () => Promise<void>;
  refreshNotices: () => Promise<void>;
}

export const useFiles = create<FilesState>((set) => ({
  files: {},
  inPage: {},
  loaded: false,
  problem: null,
  notices: [],
  refresh: async () => {
    if (!hasFileServer()) return;
    try {
      const list = await fileApi.list();
      const byId = (some: HqFile[]) =>
        Object.fromEntries(some.map((f) => [f.id, f]));
      set({
        files: byId(list.filter((f) => !isInPage(f))),
        inPage: byId(list.filter(isInPage)),
        loaded: true,
        problem: null,
      });
    } catch (err) {
      set({ problem: (err as Error).message });
    }
  },
  refreshNotices: async () => {
    if (hasFileServer()) set({ notices: await fileApi.notices() });
  },
}));

type Known = Pick<FilesState, "files" | "inPage">;

/** Ids come from links and from mods as well, so one can be any word. "constructor" is
    something on every object, and used to count as a file without a name or a kind. */
const find = ({ files, inPage }: Known, id: string): HqFile | undefined =>
  [files, inPage].find((some) => Object.hasOwn(some, id))?.[id];

/** Any file this person may see, also one that is in a page. */
export const useFile = (id: string | null | undefined): HqFile | undefined =>
  useFiles((s) => (id ? find(s, id) : undefined));

export const fileOf = (id: string): HqFile | undefined =>
  find(useFiles.getState(), id);

const put = (file: HqFile) =>
  useFiles.setState((s) =>
    isInPage(file)
      ? { inPage: { ...s.inPage, [file.id]: file } }
      : { files: { ...s.files, [file.id]: file } },
  );

const drop = (id: string) =>
  useFiles.setState((s) => {
    const { [id]: _file, ...files } = s.files;
    const { [id]: _inPage, ...inPage } = s.inPage;
    return { files, inPage };
  });

/** Changes that come close together are fetched together. */
const GATHER_MS = 150;
/** With more than this the whole list is fetched instead. A browser refuses to send
    thousands of requests at once, and what it refused would be missing. */
const MOST_ALONE = 20;

/** Loads files and keeps them as they are on the server. */
export function connectFiles() {
  const { refresh, refreshNotices } = useFiles.getState();
  const all = () => {
    void refresh();
    // The next one brings them, and nobody waits for these.
    void refreshNotices().catch(() => {});
  };
  const changed = new Set<string>();
  // A folder that moves is one change here and may be many for others at once.
  let whole = false;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const one = async (id: string) => {
    try {
      put(await fileApi.get(id));
    } catch (err) {
      // Deleted, or no longer theirs to see.
      if (err instanceof HqServerError && err.status === 404) drop(id);
      else whole = true;
    }
  };
  const catchUp = async () => {
    const ids = [...changed];
    const everything = whole || ids.length > MOST_ALONE;
    changed.clear();
    whole = false;
    await (everything ? refresh() : Promise.all(ids.map(one)));
    // What came in the meantime waits, so that answers never overtake each other.
    waiting = undefined;
    if (whole || changed.size) soon();
  };
  const soon = () => {
    waiting ??= setTimeout(() => void catchUp(), GATHER_MS);
  };
  all();
  window.addEventListener("online", all);
  const stops = [
    onRealtime("connected", all),
    onRealtime("file_notice", () => void refreshNotices().catch(() => {})),
    onRealtime("file_changed", ({ fileId, tree }) => {
      if (tree) whole = true;
      else changed.add(String(fileId));
      soon();
    }),
  ];
  return () => {
    clearTimeout(waiting);
    window.removeEventListener("online", all);
    for (const stop of stops) stop();
  };
}

/** Shows a change at once, and takes it back when the server refuses. */
async function attempt<T>(
  id: string,
  change: Partial<HqFile>,
  work: () => Promise<T>,
): Promise<T> {
  const before = fileOf(id);
  if (before) put({ ...before, ...change });
  try {
    return await work();
  } catch (err) {
    if (before) put(before);
    throw err;
  }
}

/** What people do with files. Each throws words that can be shown. */
export const fileActions = {
  async create(input: NewFile) {
    const file = await fileApi.create(input);
    put(file);
    return file;
  },
  async update(id: string, change: FileChange) {
    put(await attempt(id, change, () => fileApi.update(id, change)));
  },
  async copy(...args: Parameters<typeof fileApi.copy>) {
    const file = await fileApi.copy(...args);
    put(file);
    return file;
  },
  trash: (id: string) =>
    attempt(id, { trashed: true }, () => fileApi.trash(id)),
  untrash: (id: string) =>
    attempt(id, { trashed: false }, () => fileApi.untrash(id)),
  async remove(id: string) {
    await fileApi.remove(id);
    drop(id);
  },
  star: (id: string, on: boolean) =>
    attempt(id, { starredAt: on ? new Date().toISOString() : null }, () =>
      fileApi.star(id, on),
    ),
  opened: (id: string) =>
    attempt(id, { openedAt: new Date().toISOString() }, () =>
      fileApi.opened(id),
    ),
  put,
};
