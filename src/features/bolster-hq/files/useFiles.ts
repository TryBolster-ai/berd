import { create } from "zustand";
import { HqServerError } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { unsentPages } from "./unsentPages";
import { findOffice } from "./hasOffice";
import { fileApi, hasFileServer, type FileChange, type NewFile } from "./api";
import { mayBeOld, nowShown } from "./freshness";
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
      const now = within(list, useFiles.getState());
      set({ ...now, loaded: true, problem: null });
    } catch (err) {
      set({ problem: (err as Error).message });
    }
  },
  refreshNotices: async () => {
    if (hasFileServer()) set({ notices: await fileApi.notices() });
  },
}));

type Known = Pick<FilesState, "files" | "inPage">;

/** Puts a file aside to be fetched again, see connectFiles. */
let recheck = (_id: string) => {};

/** The whole list in place of what is there, except for files that are on screen as
    they are since after it was asked for. */
function within(list: HqFile[], now: Known): Known {
  const next = new Map(list.map((f) => [f.id, f]));
  const shown = { ...now.files, ...now.inPage };
  for (const id of new Set([...next.keys(), ...Object.keys(shown)]))
    if (mayBeOld(id, list)) {
      if (Object.hasOwn(shown, id)) next.set(id, shown[id]);
      else next.delete(id);
      recheck(id);
    } else nowShown(id);
  const all = [...next.values()];
  const byId = (some: HqFile[]) =>
    Object.fromEntries(some.map((f) => [f.id, f]));
  return {
    files: byId(all.filter((f) => !isInPage(f))),
    inPage: byId(all.filter(isInPage)),
  };
}

/** Ids come from links and from mods as well, so one can be any word. "constructor" is
    something on every object, and used to count as a file without a name or a kind. */
const fileIn = ({ files, inPage }: Known, id: string): HqFile | undefined =>
  [files, inPage].find((some) => Object.hasOwn(some, id))?.[id];

/** Any file this person may see, also one that is in a page. */
export const useFile = (id: string | null | undefined): HqFile | undefined =>
  useFiles((s) => (id ? fileIn(s, id) : undefined));

export const fileOf = (id: string): HqFile | undefined =>
  fileIn(useFiles.getState(), id);

/** Shows files as they are in an answer, or as someone just made them. */
const put = (...some: HqFile[]) => {
  useFiles.setState((s) => {
    const [files, inPage] = [{ ...s.files }, { ...s.inPage }];
    for (const file of some) (isInPage(file) ? inPage : files)[file.id] = file;
    return { files, inPage };
  });
  for (const file of some) {
    if (mayBeOld(file.id, file)) recheck(file.id);
    nowShown(file.id);
  }
};

const drop = (id: string) => {
  useFiles.setState((s) => {
    const { [id]: _file, ...files } = s.files;
    const { [id]: _inPage, ...inPage } = s.inPage;
    return { files, inPage };
  });
  nowShown(id);
};

/** Changes that come close together are fetched together. */
const GATHER_MS = 150;
/** With more than this the whole list is fetched instead. A browser refuses to send
    thousands of requests at once, and what it refused would be missing. */
const MOST_ALONE = 20;

/** The longest wait before the list is asked for again when it did not arrive. */
const LONGEST_WAIT_MS = 15_000;

/** Loads files and keeps them as they are on the server. */
export function connectFiles() {
  const { refreshNotices } = useFiles.getState();
  let failures = 0;
  /** The list, again and again until it arrives. It used to be asked for once, and what
      had changed stayed unseen until something else did. */
  const refresh = async () => {
    await useFiles.getState().refresh();
    if (useFiles.getState().problem === null) failures = 0;
    else {
      failures += 1;
      whole = true;
      soon();
    }
  };
  const all = () => {
    void refresh();
    // The next one brings them, and nobody waits for these.
    void refreshNotices().catch(() => {});
    if (hasFileServer()) void findOffice().catch(() => {});
    // Loaded apart, because the sidebar needs nothing of the editors.
    void import("./editors/office/warm")
      .then((w) => w.warmOffice(() => useFiles.getState().files))
      // It only saves time.
      .catch(() => {});
    // Loaded only when there is something, as it brings the page editor's parts.
    if (unsentPages.list().length > 0)
      void import("./editors/page/sync/leftovers").then((l) =>
        l.sendLeftovers(),
      );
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
    const ms = Math.min(LONGEST_WAIT_MS, GATHER_MS * 2 ** failures);
    waiting ??= setTimeout(() => void catchUp(), ms);
  };
  recheck = (id) => {
    changed.add(id);
    soon();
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
    recheck = () => {};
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
    if (before) {
      put(before);
      // Someone else may have changed it since.
      recheck(id);
    }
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
