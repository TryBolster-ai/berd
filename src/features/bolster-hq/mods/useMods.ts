import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { HqFile } from "../files/types";
import type {
  HqMod,
  ModBackendState,
  ModProblem,
  ModReview,
  RunningMod,
} from "./types";

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/mods${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

interface ModState {
  mods: HqMod[];
  /** What each permission lets a mod do, in words, from the server. */
  permissions: Record<string, string>;
  /** The last thing that went wrong in each running mod. */
  problems: Record<string, ModProblem>;
  /** The CSS variables each running mod has set with `hq.style`. */
  styles: Record<string, Record<string, string>>;
  panelOpen: boolean;
  /** The mod being talked about, or null for a new one. */
  panelModId: string | null;
  refresh: () => Promise<void>;
  /** `broken` is the component that cannot be shown, or all of them. */
  addProblem: (modId: string, message: string, broken?: string) => void;
  clearProblem: (modId: string) => void;
  setStyle: (modId: string, style: Record<string, string>) => void;
  openPanel: (modId: string | null) => void;
  closePanel: () => void;
}

/** For `addProblem`, when nothing of the mod can be shown. No component can have
    this name. */
export const ALL_BROKEN = "*";

export const useMods = create<ModState>((set) => ({
  mods: [],
  permissions: {},
  problems: {},
  styles: {},
  panelOpen: false,
  panelModId: null,
  refresh: async () => {
    const { mods, permissions } = await call<
      Pick<ModState, "mods" | "permissions">
    >("GET", "");
    set({ mods, permissions });
  },
  addProblem: (modId, message, broken) =>
    set((s) => {
      const was = s.problems[modId];
      const had = was?.broken ?? [];
      const now =
        had === "all" || broken === ALL_BROKEN
          ? ("all" as const)
          : [...new Set([...had, ...(broken ? [broken] : [])])];
      // Why something is missing matters more than what went wrong since.
      const shown = was && had.length > 0 && !broken ? was.message : message;
      return {
        problems: { ...s.problems, [modId]: { message: shown, broken: now } },
      };
    }),
  clearProblem: (modId) =>
    set((s) => {
      const { [modId]: _old, ...problems } = s.problems;
      return { problems };
    }),
  setStyle: (modId, style) =>
    set((s) => ({ styles: { ...s.styles, [modId]: style } })),
  openPanel: (modId) => set({ panelOpen: true, panelModId: modId }),
  closePanel: () => set({ panelOpen: false }),
}));

/** Loads mods and keeps them current. Quiet when signed out or offline. */
export function connectMods() {
  const refresh = () =>
    void useMods
      .getState()
      .refresh()
      .catch(() => {});
  refresh();
  const stops = [
    // Also after signing in, before which there was nothing to load.
    onRealtime("connected", refresh),
    onRealtime("mod_changed", refresh),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

/* Opening HQ with ?mods=off runs none, for a mod that breaks the way back to
   Settings. */
export const MODS_OFF =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("mods") === "off";

/** The mods that run for this person: their own drafts, else what is live. */
export function runningMods(mods: HqMod[], userId: string): RunningMod[] {
  return mods.flatMap<RunningMod>(({ id, enabled, draft, live }) => {
    if (draft) return [{ id, manifest: draft, isAuthor: true, isDraft: true }];
    if (live && enabled)
      return [
        {
          id,
          manifest: live.manifest,
          isAuthor: live.author === userId,
          isDraft: false,
        },
      ];
    return [];
  });
}

const draftQuery = (isDraft: boolean) => (isDraft ? "?draft=1" : "");

const act = async (path: string, body: unknown = {}) => {
  await call("POST", path, body);
  await useMods.getState().refresh();
};

export const modApi = {
  async ask(input: {
    modId: string | null;
    message: string;
    screen?: unknown;
  }) {
    const { modId } = await call<{ modId: string }>("POST", "/ask", input);
    useMods.setState({ panelModId: modId });
    await useMods.getState().refresh();
  },
  review: (id: string) => call<ModReview>("POST", `/${id}/review`, {}),
  publish: (
    id: string,
    accepted: { replaceNewer: boolean; acceptFindings: boolean },
  ) => act(`/${id}/publish`, accepted),
  backend: (id: string, isDraft: boolean) =>
    call<ModBackendState>("GET", `/${id}/backend${draftQuery(isDraft)}`),
  enterKey: async (
    id: string,
    name: string,
    value: string,
    isDraft: boolean,
  ) => {
    await call("POST", `/${id}/key${draftQuery(isDraft)}`, { name, value });
  },
  discard: (id: string) => act(`/${id}/discard`),
  undo: (id: string) => act(`/${id}/undo`),
  setEnabled: (id: string, enabled: boolean) =>
    act(`/${id}/enabled`, { enabled }),
  async remove(id: string) {
    await call("DELETE", `/${id}`);
    await useMods.getState().refresh();
  },
};

/** What a running mod can ask of the server, for the version that is running. The server
    decides by itself whose mod it is. */
const own = <T>(
  method: string,
  { id, isDraft }: RunningMod,
  path: string,
  body?: unknown,
  query: Record<string, string> = {},
) => {
  const search = new URLSearchParams({
    ...query,
    ...(isDraft ? { draft: "1" } : {}),
  }).toString();
  return call<T>(method, `/${id}/${path}${search ? `?${search}` : ""}`, body);
};

interface ModFileText {
  path: string;
  title: string;
  kind: string;
  text: string;
  updated: string;
}

export const modServer = {
  call: async (mod: RunningMod, fn: string, input: unknown) =>
    (
      await own<{ value: unknown }>("POST", mod, "call", {
        fn,
        input: input ?? null,
      })
    ).value,
  files: {
    read: async (mod: RunningMod, path: string) =>
      (
        await own<{ file: ModFileText | null }>("GET", mod, "file", undefined, {
          path,
        })
      ).file,
    save: async (
      mod: RunningMod,
      change: { path?: string; title?: string; text?: string },
    ) => (await own<{ file: HqFile }>("POST", mod, "file", change)).file,
  },
  storage: {
    all: async (mod: RunningMod) =>
      (await own<{ values: Record<string, unknown> }>("GET", mod, "storage"))
        .values,
    get: async (mod: RunningMod, key: string) =>
      (await own<{ value: unknown }>("GET", mod, "storage", undefined, { key }))
        .value,
    add: async (mod: RunningMod, key: string, by: unknown) =>
      (await own<{ value: number }>("POST", mod, "storage", { key, add: by }))
        .value,
    set: async (mod: RunningMod, key: string, value: unknown) => {
      await own("POST", mod, "storage", { key, value: value ?? null });
    },
    delete: async (mod: RunningMod, key: string) => {
      await own("POST", mod, "storage", { key });
    },
  },
  tables: {
    names: async (mod: RunningMod) =>
      (
        await own<{
          tables: Array<{ name: string; count: number; updatedAt: string }>;
        }>("GET", mod, "tables")
      ).tables,
    list: async (
      mod: RunningMod,
      table: string,
      query?: {
        where?: Record<string, unknown>;
        orderBy?: string;
        desc?: boolean;
        limit?: number;
        offset?: number;
      },
    ) => {
      const params: Record<string, string> = { table };
      if (query?.where && Object.keys(query.where).length > 0) {
        params.where = JSON.stringify(query.where);
      }
      if (query?.orderBy) params.orderBy = query.orderBy;
      if (query?.desc === false) params.desc = "0";
      if (query?.limit !== undefined) params.limit = String(query.limit);
      if (query?.offset !== undefined) params.offset = String(query.offset);
      return own<{ rows: Record<string, unknown>[]; total: number }>(
        "GET",
        mod,
        "tables",
        undefined,
        params,
      );
    },
    get: async (mod: RunningMod, table: string, id: string) =>
      (
        await own<{ row: Record<string, unknown> | null }>(
          "POST",
          mod,
          "tables",
          { action: "get", table, id },
        )
      ).row,
    count: async (
      mod: RunningMod,
      table: string,
      where?: Record<string, unknown>,
    ) =>
      (
        await own<{ count: number }>("POST", mod, "tables", {
          action: "count",
          table,
          where,
        })
      ).count,
    insert: async (
      mod: RunningMod,
      table: string,
      row: Record<string, unknown>,
    ) =>
      (
        await own<{ row: Record<string, unknown> }>("POST", mod, "tables", {
          action: "insert",
          table,
          row,
        })
      ).row,
    upsert: async (
      mod: RunningMod,
      table: string,
      id: string,
      row: Record<string, unknown>,
    ) =>
      (
        await own<{ row: Record<string, unknown> }>("POST", mod, "tables", {
          action: "upsert",
          table,
          id,
          row,
        })
      ).row,
    delete: async (mod: RunningMod, table: string, id: string) => {
      await own("POST", mod, "tables", { action: "delete", table, id });
    },
    clear: async (mod: RunningMod, table: string) => {
      await own("POST", mod, "tables", { action: "clear", table });
    },
  },
};
