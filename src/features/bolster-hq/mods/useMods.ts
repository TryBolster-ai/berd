import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { HqMod, RunningMod } from "./types";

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
  problems: Record<string, string>;
  panelOpen: boolean;
  /** The mod being talked about, or null for a new one. */
  panelModId: string | null;
  refresh: () => Promise<void>;
  setProblem: (modId: string, problem: string | null) => void;
  openPanel: (modId: string | null) => void;
  closePanel: () => void;
}

export const useMods = create<ModState>((set) => ({
  mods: [],
  permissions: {},
  problems: {},
  panelOpen: false,
  panelModId: null,
  refresh: async () => {
    const { mods, permissions } = await call<
      Pick<ModState, "mods" | "permissions">
    >("GET", "");
    set({ mods, permissions });
  },
  setProblem: (modId, problem) =>
    set((s) => {
      const { [modId]: _old, ...rest } = s.problems;
      return { problems: problem ? { ...rest, [modId]: problem } : rest };
    }),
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
  return onRealtime("mod_changed", refresh);
}

/* Opening HQ with ?mods=off runs none, for a mod that breaks the way back to
   Settings. */
export const MODS_OFF =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("mods") === "off";

/** The mods that run for this person: their own drafts, else what is live. */
export function runningMods(mods: HqMod[], userId: string): RunningMod[] {
  return mods.flatMap(({ id, enabled, draft, live }) => {
    if (draft) return [{ id, manifest: draft, isAuthor: true }];
    if (live && enabled)
      return [
        { id, manifest: live.manifest, isAuthor: live.author === userId },
      ];
    return [];
  });
}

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
  publish: (id: string, replaceNewer: boolean) =>
    act(`/${id}/publish`, { replaceNewer }),
  discard: (id: string) => act(`/${id}/discard`),
  undo: (id: string) => act(`/${id}/undo`),
  setEnabled: (id: string, enabled: boolean) =>
    act(`/${id}/enabled`, { enabled }),
  async remove(id: string) {
    await call("DELETE", `/${id}`);
    await useMods.getState().refresh();
  },
};

export const modStorage = {
  all: async (id: string) =>
    (await call<{ values: Record<string, unknown> }>("GET", `/${id}/storage`))
      .values,
  set: async (id: string, key: string, value: unknown) => {
    await call("POST", `/${id}/storage`, { key, value: value ?? null });
  },
  delete: async (id: string, key: string) => {
    await call("POST", `/${id}/storage`, { key });
  },
};
