import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type {
  DbConfig,
  DbEngine,
  DbMember,
  DbResult,
  DbTableInfo,
  HqDatabase,
} from "./types";

export const callDatabases = <T>(
  method: string,
  path: string,
  body?: unknown,
) =>
  callHqServer<T>(
    method,
    `/api/v1/databases${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

interface DatabasesState {
  databases: HqDatabase[];
  loaded: boolean;
  tablesById: Record<string, DbTableInfo[]>;
  loadingTables: Record<string, boolean>;
  /** Why the tables of a database could not be read, by its id, until they can be. */
  tablesErrorById: Record<string, string | undefined>;
  activeId: string | null;
  activeTable: string | null;
  activeTab: "overview" | "tables" | "settings" | "script";
  /** The one that shows while the tab is `script`. */
  activeScriptId: string | null;
  addDialogOpen: boolean;
  refresh: () => Promise<void>;
  loadTables: (id: string, force?: boolean) => Promise<DbTableInfo[]>;
  setAddDialogOpen: (open: boolean) => void;
}

export const useDatabases = create<DatabasesState>((set, get) => ({
  databases: [],
  loaded: false,
  tablesById: {},
  loadingTables: {},
  tablesErrorById: {},
  activeId: null,
  activeTable: null,
  activeTab: "overview",
  activeScriptId: null,
  addDialogOpen: false,

  refresh: async () => {
    const res = await callDatabases<{ databases: HqDatabase[] }>("GET", "");
    set({ databases: res.databases, loaded: true });
  },

  loadTables: async (id, force = false) => {
    const existing = get().tablesById[id];
    if (existing && !force) return existing;
    if (get().loadingTables[id]) return existing ?? [];
    set((s) => ({ loadingTables: { ...s.loadingTables, [id]: true } }));
    try {
      const res = await callDatabases<{ tables: DbTableInfo[] }>(
        "GET",
        `/${encodeURIComponent(id)}/tables`,
      );
      set((s) => ({
        tablesById: { ...s.tablesById, [id]: res.tables },
        loadingTables: { ...s.loadingTables, [id]: false },
        tablesErrorById: { ...s.tablesErrorById, [id]: undefined },
      }));
      return res.tables;
    } catch (err) {
      /* Kept, because adding a database does not try it. A wrong password or a host that
         HQ cannot reach used to look like a database with no tables. */
      set((s) => ({
        loadingTables: { ...s.loadingTables, [id]: false },
        tablesErrorById: {
          ...s.tablesErrorById,
          [id]: err instanceof Error ? err.message : String(err),
        },
      }));
      return existing ?? [];
    }
  },

  setAddDialogOpen: (addDialogOpen) => set({ addDialogOpen }),
}));

/** Shows a database: one of its tables, one of someone's scripts for it, or what there is. */
export function openDatabase(
  id: string,
  { table, scriptId }: { table?: string; scriptId?: string } = {},
) {
  useDatabases.setState({
    activeId: id,
    activeTable: table ?? null,
    activeScriptId: scriptId ?? null,
    activeTab: scriptId ? "script" : table ? "tables" : "overview",
  });
  useBolsterHqStore.getState().switchView("database");
}

export function connectDatabases() {
  const load = () => {
    void useDatabases
      .getState()
      .refresh()
      .catch(() => {});
  };
  load();
  return onRealtime("connected", load);
}

export const databaseApi = {
  create: async (input: {
    name: string;
    engine: DbEngine;
    config: DbConfig;
    secrets?: Record<string, string>;
    visibility?: "private" | "company";
    members?: DbMember[];
  }) => {
    const res = await callDatabases<{ database: HqDatabase }>(
      "POST",
      "",
      input,
    );
    await useDatabases.getState().refresh();
    return res.database;
  },

  update: async (
    id: string,
    patch: {
      name?: string;
      engine?: DbEngine;
      config?: DbConfig;
      secrets?: Record<string, string>;
      visibility?: "private" | "company";
      members?: DbMember[];
    },
  ) => {
    const res = await callDatabases<{ database: HqDatabase }>(
      "PATCH",
      `/${encodeURIComponent(id)}`,
      patch,
    );
    await useDatabases.getState().refresh();
    // What was read before is from the old connection, or is why that one failed.
    if (patch.config || patch.secrets || patch.engine)
      void useDatabases.getState().loadTables(id, true);
    return res.database;
  },

  remove: async (id: string) => {
    await callDatabases<{ ok: boolean }>(
      "DELETE",
      `/${encodeURIComponent(id)}`,
    );
    if (useDatabases.getState().activeId === id) {
      useDatabases.setState({ activeId: null, activeTable: null });
    }
    await useDatabases.getState().refresh();
  },

  test: (id: string) =>
    callDatabases<{
      ok: boolean;
      version?: string;
      durationMs?: number;
      error?: string;
    }>("POST", `/${encodeURIComponent(id)}/test`, {}),

  browseTable: (
    id: string,
    table: string,
    opts: {
      limit?: number;
      offset?: number;
      orderBy?: string;
      orderDir?: "asc" | "desc";
    } = {},
  ) => {
    const qs = new URLSearchParams();
    if (opts.limit) qs.set("limit", String(opts.limit));
    if (opts.offset) qs.set("offset", String(opts.offset));
    if (opts.orderBy) qs.set("orderBy", opts.orderBy);
    if (opts.orderDir) qs.set("orderDir", opts.orderDir);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return callDatabases<DbResult>(
      "GET",
      `/${encodeURIComponent(id)}/tables/${encodeURIComponent(table)}${suffix}`,
    );
  },
};
