import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { AppConnection, OutsideApp } from "./types";

const call = <T>(method: string, path = "", body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/apps${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

interface AppsState {
  /** False until the server has answered. Offline nobody can say what is missing, so
      then no page asks for anything. */
  loaded: boolean;
  apps: OutsideApp[];
  /** The app whose window is open, or several to choose one from. */
  opened: string[] | null;
  refresh: () => Promise<void>;
}

/* What HQ is connected to, for every page that shows or needs it. Whether GitHub or an
   AI account was connected used to be worked out apart in each place, from three
   different answers of the server. */
export const useApps = create<AppsState>((set) => ({
  loaded: false,
  apps: [],
  opened: null,
  refresh: async () => {
    const { apps } = await call<{ apps: OutsideApp[] }>("GET");
    set({ loaded: true, apps });
  },
}));

const refresh = () => useApps.getState().refresh();

/** Keeps them current for as long as HQ is open. Quiet when signed out or offline. */
export function connectApps() {
  const again = () => void refresh().catch(() => {});
  again();
  const stops = (
    [
      // Also after signing in, before which there was nothing to load.
      "connected",
      "workspace_refresh",
      "apps_changed",
      // A provider that stops taking its key says so when its models are read.
      "models_changed",
    ] as const
  ).map((event) => onRealtime(event, again));
  return () => {
    for (const stop of stops) stop();
  };
}

/** Opens the window of one app, from wherever it is needed. With several, a person picks
    one first. */
export const openApp = (...ids: string[]) => useApps.setState({ opened: ids });
export const closeApp = () => useApps.setState({ opened: null });

const NONE: AppConnection[] = [];

/** The connections of one app, for a form that has to say which one to use. */
export const useConnections = (appId: string) =>
  useApps((s) => s.apps.find((a) => a.id === appId)?.connections ?? NONE);

export interface SecretInput {
  secret?: string;
  webhookSecret?: string;
}

/** A secret that HQ made itself. It is told once and never again. */
export interface Connected {
  id: string;
  secret: string | null;
  secretName: string;
}

const connectionsOf = (appId: string, id = "") =>
  `/${appId}/connections${id && `/${id}`}`;

export const appsApi = {
  async connect(
    appId: string,
    input: SecretInput & { name: string; config: Record<string, string> },
  ) {
    const made = await call<Connected>("POST", connectionsOf(appId), input);
    await refresh();
    return made;
  },
  /** Another secret for the same connection, so that what uses it goes on. */
  async change(appId: string, id: string, input: SecretInput) {
    await call("PATCH", connectionsOf(appId, id), input);
    await refresh();
  },
  async disconnect(appId: string, id: string) {
    await call("DELETE", connectionsOf(appId, id));
    await refresh();
  },
};
