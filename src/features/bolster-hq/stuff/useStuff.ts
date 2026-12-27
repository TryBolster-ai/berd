import { create } from "zustand";
import { tellProblem } from "../files/drive/tell";
import { setFoldersOpen } from "../files/drive/openFolders";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { isFileId, isFolder, type Move, type Place } from "./tree";

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/stuff${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

interface StuffState {
  /** Only those of things this person may see. */
  places: Place[];
  /** False until the server has answered, or could not, or took longer than WAIT_MS.
      Before that nothing shows, or everything would be in one place for a moment and
      then jump to another. */
  settled: boolean;
}

/* Where people put things in "Stuff", from the server. Not kept offline: without the
   server everything is loose, and can still be opened. */
export const useStuff = create<StuffState>(() => ({
  places: [],
  settled: false,
}));

/** Changes on their way. What the server said before they arrived is out of date. */
let changing = 0;
let asked = 0;
/** What the server last said, with the changes it took since. */
let known: Place[] = [];

/** Says that this app shows what is in folders of Files. One from before does not, and
    gets that where it comes from. */
const IN_FILES = "?in=files";

async function refresh() {
  if (changing) return;
  const mine = ++asked;
  try {
    const { places } = await call<{ places: Place[] }>("GET", IN_FILES);
    // A change since then asks again when it is done.
    if (mine !== asked || changing) return;
    known = places;
  } catch {
    // It can be a change that did not arrive either.
    if (mine !== asked || changing) return;
  }
  useStuff.setState({ places: known, settled: true });
}

/** Shows a change at once and sends it. What is there comes back when it is refused. */
async function change<T>(
  show: (places: Place[]) => Place[],
  send: () => Promise<T>,
): Promise<T | null> {
  changing++;
  useStuff.setState((s) => ({ places: show(s.places) }));
  try {
    const done = await send();
    known = show(known);
    return done;
  } catch (err) {
    tellProblem(err);
    return null;
  } finally {
    changing--;
    await refresh();
  }
}

export const stuffActions = {
  /** @param ready waits for it before telling the server, which has to know a thing
      before it can have a place */
  async put(moves: Move[], ready?: Promise<unknown>) {
    if (moves.length === 0) return;
    await change(
      (places) => {
        const next = new Map(places.map((p) => [p.id, p]));
        for (const { makesRoom: _, ...m } of moves)
          next.set(m.id, { title: "", ...next.get(m.id), ...m });
        return [...next.values()];
      },
      async () => {
        await ready;
        await call("POST", "/places", { moves });
      },
    );
  },

  /** Forgets where something was put, so that it is loose. A folder is deleted, and what is in it
      takes its place. Not the files, when that is in a folder of Files: which files are in
      there is up to Files, where they still are. */
  async remove(id: string) {
    await change(
      (places) => {
        const gone = places.find((p) => p.id === id);
        return places.flatMap((p) => {
          if (p.id === id) return [];
          if (p.parentId !== id || !gone || !isFolder(id)) return [p];
          const { parentId, position } = gone;
          if (parentId && isFileId(parentId) && isFileId(p.id)) return [];
          return [{ ...p, parentId, position }];
        });
      },
      () => call("DELETE", `/places/${encodeURIComponent(id)}`),
    );
  },

  /** The same for something that goes to a folder of Files at the same time.
      @returns puts it here again, for when that is undone */
  takeOut(id: string) {
    const place = useStuff.getState().places.find((p) => p.id === id);
    void this.remove(id);
    return () => {
      if (place) void this.put([{ ...place, makesRoom: false }]);
    };
  },

  /** Gives its id, or null when it could not be made. */
  async addFolder(
    title: string,
    { parentId, position }: Pick<Place, "parentId" | "position">,
  ) {
    const made = await change(
      (places) => places,
      () =>
        call<{ place: Place }>("POST", "/folders", {
          title,
          parentId,
          position,
        }),
    );
    if (made && parentId) setOpen(parentId, true);
    return made?.place.id ?? null;
  },

  async rename(id: string, title: string) {
    await change(
      (places) => places.map((p) => (p.id === id ? { ...p, title } : p)),
      () => call("PATCH", `/folders/${encodeURIComponent(id)}`, { title }),
    );
  },

  async setAccess(
    id: string,
    patch: { private?: boolean; memberIds?: string[] },
  ) {
    await change(
      (places) =>
        places.map((p) =>
          p.id === id
            ? {
                ...p,
                ...(typeof patch.private === "boolean"
                  ? { private: patch.private }
                  : {}),
                ...(patch.memberIds ? { memberIds: patch.memberIds } : {}),
              }
            : p,
        ),
      () => call("PATCH", `/folders/${encodeURIComponent(id)}`, patch),
    );
  },
};

/** This is everyone's sidebar, so a server that is slow to answer must not keep people
    from their channels. After this everything shows loose, and moves when the answer is
    there. */
const WAIT_MS = 2_000;

/** Many files can come to someone at once, and one question is enough for all. */
const GATHER_MS = 300;

/** Loads the places and keeps them current. The server leaves out those of things that
    someone may not see, so they are read again too when that may have changed. */
export function connectStuff() {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    waiting ??= setTimeout(() => {
      waiting = undefined;
      void refresh();
    }, GATHER_MS);
  };
  void refresh();
  const longEnough = setTimeout(
    () => useStuff.setState({ settled: true }),
    WAIT_MS,
  );
  const stops = [
    onRealtime("connected", () => void refresh()),
    onRealtime("stuff_changed", () => void refresh()),
    onRealtime("workspace_refresh", soon),
    onRealtime("mod_changed", soon),
    onRealtime("file_changed", ({ tree }) => {
      if (tree) soon();
    }),
  ];
  return () => {
    clearTimeout(waiting);
    clearTimeout(longEnough);
    for (const stop of stops) stop();
  };
}

/* Which folders are open is each person's own, and kept with those of Files, by the id
   that a file has there. Products with coding sessions start open and remember when
   someone closes them. */
const isProductId = (id: string) => id.startsWith("product:");
const keptAs = (id: string) =>
  isFileId(id)
    ? id.slice("file:".length)
    : isProductId(id)
      ? `closed:${id}`
      : id;

export const isOpenIn = (kept: ReadonlySet<string>) => (id: string) =>
  isProductId(id) ? !kept.has(keptAs(id)) : kept.has(keptAs(id));

export const setOpen = (id: string, open: boolean) =>
  setFoldersOpen([keptAs(id)], isProductId(id) ? !open : open);
