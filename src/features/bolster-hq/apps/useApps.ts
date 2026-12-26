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

/** A secret that HQ made itself. It is told once and never again. */
export interface Connected {
  id: string;
  secret: string | null;
  secretName: string;
}

export type AppsPageMode = "launcher" | "marketplace";

interface AppsState {
  /** False until the server has answered once. Until then nobody can say what is
      missing, so no page asks for anything. */
  loaded: boolean;
  /** The last reading did not work. While nothing was ever read, pages say so: they used
      to stay empty without a word, as if nothing was missing. */
  failed: boolean;
  apps: OutsideApp[];
  /** The app whose window is open, or several to choose one from. */
  opened: string[] | null;
  /** What was connected just now, with a secret that has to be copied before the window
      closes. Kept here and not in the window, because it can come after the window was
      closed. */
  made: (Connected & { appId: string })[];
  /** Whether the Apps page shows the multifunction launcher or the full 2-column catalog. */
  pageMode: AppsPageMode;
  /** The workspace view to return to when closing the Apps page. */
  returnView: ReturnType<typeof useBolsterHqStore.getState>["view"] | null;
  refresh: () => Promise<void>;
}

/* What HQ is connected to, for every page that shows or needs it. Whether GitHub or an
   AI account was connected used to be worked out apart in each place, from three
   different answers of the server. */
export const useApps = create<AppsState>((set) => ({
  loaded: false,
  failed: false,
  apps: [],
  opened: null,
  made: [],
  pageMode: "launcher",
  returnView: null,
  refresh: async () => {
    try {
      const { apps } = await call<{ apps: OutsideApp[] }>("GET");
      set({ loaded: true, failed: false, apps });
    } catch (err) {
      set({ failed: true });
      throw err;
    }
  },
}));

/** Reads them again, and stays quiet when that does not work: `failed` says it. */
export const refreshApps = () =>
  useApps
    .getState()
    .refresh()
    .catch(() => {});

/** Keeps them current for as long as HQ is open. Quiet when signed out or offline. */
export function connectApps() {
  const again = () => void refreshApps();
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

/** Opens the Apps screen on the Bolster multifunction search & quick-pin launcher. */
export const openAppsLauncher = () => {
  const store = useBolsterHqStore.getState();
  useApps.setState((s) => ({
    pageMode: "launcher",
    returnView:
      store.view !== "apps" && store.view !== "settings"
        ? store.view
        : s.returnView,
  }));
  store.switchView("apps");
};

/** Opens the Apps screen directly on the full 2-column Integrations & App Marketplace. */
export const openAppsMarketplace = () => {
  const store = useBolsterHqStore.getState();
  useApps.setState((s) => ({
    pageMode: "marketplace",
    returnView:
      store.view !== "apps" && store.view !== "settings"
        ? store.view
        : s.returnView,
  }));
  store.switchView("apps");
};

/** Closes the Apps screen back to where the person came from. */
export const closeAppsView = () => {
  const target = useApps.getState().returnView ?? "canvas";
  useBolsterHqStore
    .getState()
    .switchView(target === "apps" ? "canvas" : target);
};
/** Closes it, and forgets the secrets it showed. One that was made for another app
    meanwhile comes next, so that no window is taken away from a person to show it. */
export const closeApp = () =>
  useApps.setState(({ opened, made }) => {
    const unseen = made.filter((m) => !opened?.includes(m.appId));
    return { made: unseen, opened: unseen.length ? [unseen[0].appId] : null };
  });

const NONE: AppConnection[] = [];

/** The connections of one app, for a form that has to say which one to use. */
export const useConnections = (appId: string) =>
  useApps((s) => s.apps.find((a) => a.id === appId)?.connections ?? NONE);

/** Whether a connection does its work. One that waits for its first use counts, because
    there is nothing left to do here. One that is gone does not. */
export const works = (connection: AppConnection | undefined) =>
  connection !== undefined && connection.status !== "broken";

/** The one to start with in such a form: the first that works. It used to be the oldest,
    also after its app had stopped taking it, and what was made with it failed later. */
export const bestOf = (connections: AppConnection[]) =>
  connections.find(works) ?? connections[0];

export interface SecretInput {
  secret?: string;
  webhookSecret?: string;
}

const connectionsOf = (appId: string, id = "") =>
  `/${appId}/connections${id && `/${id}`}`;

/* Each shows how things are now when it is done. When only that reading fails, the thing
   itself was done all the same: saying that it failed lost a secret that is told once, and
   people connected a second time. The next reading catches up. */
export const appsApi = {
  /** Closing the window does not stop it, because the other side may have answered
      already. So a secret that comes after that opens the window again: it was made, and
      nobody would ever have seen it. */
  async connect(
    appId: string,
    input: SecretInput & { name: string; config: Record<string, string> },
  ) {
    const made = await call<Connected>("POST", connectionsOf(appId), input);
    useApps.setState((s) =>
      made.secret || s.opened?.includes(appId)
        ? {
            made: [...s.made, { ...made, appId }],
            opened: s.opened ?? [appId],
          }
        : {},
    );
    await refreshApps();
  },
  /** Another secret for the same connection, so that what uses it goes on. */
  async change(appId: string, id: string, input: SecretInput) {
    await call("PATCH", connectionsOf(appId, id), input);
    await refreshApps();
  },
  async disconnect(appId: string, id: string) {
    await call("DELETE", connectionsOf(appId, id));
    // Its secret opens nothing any more, and the window has its form again.
    useApps.setState((s) => ({
      made: s.made.filter((m) => m.appId !== appId || m.id !== id),
    }));
    await refreshApps();
  },
};
