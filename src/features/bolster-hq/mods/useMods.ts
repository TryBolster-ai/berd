import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { HqMod, ModBackendState, ModReview, RunningMod } from "./types";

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
  /** The CSS variables each running mod has set with `hq.style`. */
  styles: Record<string, Record<string, string>>;
  panelOpen: boolean;
  /** The mod being talked about, or null for a new one. */
  panelModId: string | null;
  refresh: () => Promise<void>;
  setProblem: (modId: string, problem: string | null) => void;
  setStyle: (modId: string, style: Record<string, string>) => void;
  openPanel: (modId: string | null) => void;
  closePanel: () => void;
}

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
  setProblem: (modId, problem) =>
    set((s) => {
      const { [modId]: _old, ...rest } = s.problems;
      return { problems: problem ? { ...rest, [modId]: problem } : rest };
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
  return onRealtime("mod_changed", refresh);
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

/** What a running mod can ask of the server, for the version that is running. */
const own = <T>(
  method: string,
  { id, isDraft }: RunningMod,
  path: string,
  body?: unknown,
) => call<T>(method, `/${id}/${path}${draftQuery(isDraft)}`, body);

export const modServer = {
  call: async (mod: RunningMod, fn: string, input: unknown) =>
    (
      await own<{ value: unknown }>("POST", mod, "call", {
        fn,
        input: input ?? null,
      })
    ).value,
  storage: {
    all: async (mod: RunningMod) =>
      (await own<{ values: Record<string, unknown> }>("GET", mod, "storage"))
        .values,
    set: async (mod: RunningMod, key: string, value: unknown) => {
      await own("POST", mod, "storage", { key, value: value ?? null });
    },
    delete: async (mod: RunningMod, key: string) => {
      await own("POST", mod, "storage", { key });
    },
  },
};
