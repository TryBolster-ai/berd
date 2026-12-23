import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { PickedModel } from "../models/types";
import type {
  AgentPicks,
  AgentRole,
  Bug,
  Change,
  Competitors,
  DesignSystem,
  HealthTab,
  Mockup,
  Product,
  ProductDetail,
  ProductRepo,
  ProductsHome,
  ProductTab,
  RoutineKind,
  SystemValues,
} from "./types";

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/products${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

type Drawing = Pick<Mockup, "id" | "desktopHtml" | "phoneHtml">;
/** Drawings are large and never change, so each is asked for once. The server sends a
    product many times while an agent works, and leaves them out. */
const drawings = new Map<string, Drawing>();

/* During an update an older server can answer, which knows no agents and no deep changes.
   The screens may count on both. */
const NO_SETTINGS = { deepLimitUsd: 40, agents: {} };
const NO_CHOICE = { deep: false, agents: {} };
const filled = <T extends Pick<ProductDetail, "product" | "changes">>(
  detail: T,
): T => ({
  ...detail,
  product: {
    ...detail.product,
    settings: { ...NO_SETTINGS, ...detail.product.settings },
  },
  changes: detail.changes.map((c) => ({ ...NO_CHOICE, ...c })),
});

async function withDrawings(
  productId: string,
  detail: Omit<ProductDetail, "mockups"> & {
    mockups: Omit<Mockup, "desktopHtml" | "phoneHtml">[];
  },
): Promise<ProductDetail> {
  if (detail.mockups.some((m) => !drawings.has(m.id))) {
    const fresh = await call<{ drawings: Drawing[] }>(
      "GET",
      `/${productId}/drawings`,
    );
    for (const drawing of fresh.drawings) drawings.set(drawing.id, drawing);
  }
  return {
    ...detail,
    mockups: detail.mockups.flatMap((m) => {
      const drawing = drawings.get(m.id);
      return drawing ? [{ ...m, ...drawing }] : [];
    }),
  };
}

/** What is open under Products: every product, the design systems, or one product. */
export type ProductsPlace =
  | { page: "all" }
  | { page: "systems"; systemId?: string }
  | {
      page: "product";
      productId: string;
      tab: ProductTab;
      healthTab: HealthTab;
      /** A change opened in full, over the Work tab. */
      changeId?: string;
      /** A mock-up series selected on the canvas. */
      seriesId?: string;
      settings?: boolean;
    };

interface ProductsState {
  home: ProductsHome | null;
  details: Record<string, ProductDetail>;
  place: ProductsPlace;
  error: string;
  refreshHome: () => Promise<void>;
  refresh: (productId: string) => Promise<void>;
}

/* Products live on the server only, like workflows. Nothing is kept offline, because
   everything here needs the server anyway. */
export const useProducts = create<ProductsState>((set) => ({
  home: null,
  details: {},
  place: { page: "all" },
  error: "",
  refreshHome: async () => {
    try {
      set({ home: await call<ProductsHome>("GET", ""), error: "" });
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : "Products are not available",
      });
      throw err;
    }
  },
  refresh: async (productId) => {
    const detail = await withDrawings(
      productId,
      filled(await call("GET", `/${productId}`)),
    );
    set((s) => ({ details: { ...s.details, [productId]: detail } }));
  },
}));

/** While an admin has paused everything, no product does anything by itself. */
export const useAllPaused = () =>
  useProducts((s) => Boolean(s.home?.allPaused));

const show = (place: ProductsPlace) => {
  useProducts.setState({ place });
  useBolsterHqStore.getState().switchView("product");
};

/** Goes to a product, on the tab that was open there unless another is named. */
export function openProduct(
  productId: string,
  to: Partial<Omit<Extract<ProductsPlace, { page: "product" }>, "page">> = {},
) {
  const { place } = useProducts.getState();
  const same = place.page === "product" && place.productId === productId;
  show({
    page: "product",
    productId,
    // Once its product manager is on, the chat takes the place of the setup.
    tab: same ? place.tab : "setup",
    healthTab: same ? place.healthTab : "usage",
    ...to,
  });
}
export const openAllProducts = () => show({ page: "all" });
export const openSystems = (systemId?: string) =>
  show({ page: "systems", systemId });

/** Loads products and keeps them current. Quiet when signed out or offline. */
export function connectProducts() {
  const { refreshHome, refresh } = useProducts.getState();
  const all = () => {
    void refreshHome().catch(() => {});
    for (const id of Object.keys(useProducts.getState().details))
      void refresh(id).catch(() => {});
  };
  all();
  // Many things change at once while an agent works, and one reading shows them all.
  const waiting = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = (productId: string) => {
    waiting.add(productId);
    timer ??= setTimeout(() => {
      timer = undefined;
      void refreshHome().catch(() => {});
      for (const id of waiting)
        if (id in useProducts.getState().details)
          void refresh(id).catch(() => {});
      waiting.clear();
    }, 250);
  };
  const stops = [
    onRealtime("connected", all),
    onRealtime("product_changed", ({ productId }) => soon(String(productId))),
  ];
  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}

/** Does something on the server, then shows how things are now. When only the reading
    after it fails, it was done all the same: saying that it failed made people send a
    message twice, or lose a key that is shown once. The next reading catches up. */
async function change<T>(
  productId: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const result = await call<T>(method, path, body);
  const { refreshHome, refresh, details } = useProducts.getState();
  await Promise.allSettled([
    refreshHome(),
    ...(productId && productId in details ? [refresh(productId)] : []),
  ]);
  return result;
}

type RepoInput = Omit<ProductRepo, "id">;

/** Picked models as the server is asked for them. It keeps the rest of each itself. */
const asked = (picks: AgentPicks) =>
  Object.fromEntries(
    Object.entries(picks).map(([role, picked]) => [
      role,
      picked && { provider: picked.provider, model: picked.model.id },
    ]),
  );

export const productApi = {
  create: (input: { name: string; covers: string }) =>
    change<{ product: Product }>(null, "POST", "", input),
  update: (
    id: string,
    patch: Partial<
      Pick<Product, "name" | "covers" | "words" | "responsibleId" | "paused">
    > & { settings?: Partial<Omit<Product["settings"], "agents">> },
  ) => change(id, "PATCH", `/${id}`, patch),
  remove: (id: string) => change(null, "DELETE", `/${id}`),
  pauseAll: (paused: boolean) => change(null, "POST", "/pause", { paused }),

  /** Repositories a GitHub connection can see, for picking from. */
  githubRepos: (connectionId: string) =>
    call<{
      repos: { name: string; defaultBranch: string; private: boolean }[];
    }>("GET", `/github/${connectionId}/repos`),
  addRepo: (id: string, repo: Partial<RepoInput>) =>
    change(id, "POST", `/${id}/repos`, repo),
  updateRepo: (id: string, repoId: string, repo: Partial<RepoInput>) =>
    change(id, "PATCH", `/${id}/repos/${repoId}`, repo),
  removeRepo: (id: string, repoId: string) =>
    change(id, "DELETE", `/${id}/repos/${repoId}`),

  /** Its routines keep the time of whoever sets it up, until somebody changes that. */
  startSetup: (id: string) =>
    change(id, "POST", `/${id}/setup/start`, {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  /** Without a name the product manager reads the code and picks one. */
  setNorthStar: (id: string, star?: { name: string; why: string }) =>
    change(id, "POST", `/${id}/setup/north-star`, star ?? {}),
  /** The first pull request, or `alreadyCounted` when Bolster counts it today. */
  startCount: (id: string, alreadyCounted = false) =>
    change(id, "POST", `/${id}/setup/count`, { alreadyCounted }),
  writeBaseline: (id: string) =>
    change(id, "POST", `/${id}/setup/baseline`, {}),
  finishSetup: (id: string) => change(id, "POST", `/${id}/setup/finish`, {}),

  updateSpec: (
    id: string,
    patch: { purpose?: string; always?: string; goal?: string },
  ) => change(id, "PATCH", `/${id}/spec`, patch),
  addKeep: (id: string, keep: { text: string; place: string; why: string }) =>
    change(id, "POST", `/${id}/keeps`, keep),
  updateKeep: (
    id: string,
    keepId: string,
    patch: { text?: string; place?: string; why?: string },
  ) => change(id, "PATCH", `/${id}/keeps/${keepId}`, patch),
  confirmKeep: (id: string, keepId: string) =>
    change(id, "POST", `/${id}/keeps/${keepId}/confirm`, {}),
  dropKeep: (id: string, keepId: string, why: string) =>
    change(id, "POST", `/${id}/keeps/${keepId}/drop`, { why }),
  /** Takes a drafted line away before anyone confirmed it. */
  removeKeep: (id: string, keepId: string) =>
    change(id, "DELETE", `/${id}/keeps/${keepId}`),

  reportBug: (bug: {
    title: string;
    body: string;
    page: string;
    companies: string[];
    stopsWork: boolean;
    productId: string | null;
  }) => change<{ bug: Bug }>(bug.productId, "POST", "/bugs", bug),
  updateBug: (
    bug: Bug,
    patch: Partial<{
      productId: string;
      status: Bug["status"];
      first: boolean;
      stopsWork: boolean;
    }>,
  ) => change(bug.productId, "PATCH", `/bugs/${bug.id}`, patch),
  /** The reports joined into one bug. */
  bugReports: (bugId: string) =>
    call<{ reports: Bug[] }>("GET", `/bugs/${bugId}/reports`),
  /** Takes a report out of the bug it was joined to. */
  separateBug: (productId: string, bugId: string) =>
    change(productId, "POST", `/bugs/${bugId}/separate`, {}),
  planFix: (productId: string, bugId: string) =>
    change(productId, "POST", `/bugs/${bugId}/plan`, {}),

  say: (
    id: string,
    message: {
      text: string;
      /** Two at most. A drawing on the canvas comes first. */
      pictureIds?: string[];
      /** What the marks on the drawing point at, in words. */
      marks?: string[];
      screenId?: string;
      seriesId?: string;
      changeId?: string;
    },
  ) => change(id, "POST", `/${id}/messages`, message),

  /** Picks the model for one role, for everything this product does. null goes back to
      HQ's pick. */
  pickAgent: (id: string, role: AgentRole, picked: PickedModel | null) =>
    change(id, "PATCH", `/${id}`, {
      settings: { agents: asked({ [role]: picked }) },
    }),
  /** How one change is made: by several agents or the usual way, and by which. */
  chooseHow: (change_: Change, how: { deep: boolean; agents: AgentPicks }) =>
    change(change_.productId, "PATCH", `/changes/${change_.id}`, {
      deep: how.deep,
      agents: asked(how.agents),
    }),

  makePlan: (change_: Change) =>
    change(change_.productId, "POST", `/changes/${change_.id}/plan`, {}),
  buildIt: (change_: Change) =>
    change(change_.productId, "POST", `/changes/${change_.id}/build`, {}),
  drop: (change_: Change, why = "") =>
    change(change_.productId, "POST", `/changes/${change_.id}/drop`, { why }),
  askForMore: (change_: Change, text: string) =>
    change(change_.productId, "POST", `/changes/${change_.id}/revise`, {
      text,
    }),
  stop: (change_: Change) =>
    change(change_.productId, "POST", `/changes/${change_.id}/stop`, {}),
  /** Goes on after it got stuck or reached its limit, with as much again to spend. */
  goOn: (change_: Change) =>
    change(change_.productId, "POST", `/changes/${change_.id}/continue`, {}),
  undo: (change_: Change) =>
    change(change_.productId, "POST", `/changes/${change_.id}/undo`, {}),
  /** Has the server look at its pull request now. What it finds comes as a change. */
  lookAt: (changeId: string) =>
    call<unknown>("POST", `/changes/${changeId}/look`, {}),
  /** The lines a change adds and removes, from GitHub. */
  diff: (change_: Change) =>
    call<{ files: { path: string; patch: string }[] }>(
      "GET",
      `/changes/${change_.id}/diff`,
    ),

  addLesson: (id: string, text: string) =>
    change(id, "POST", `/${id}/lessons`, { text }),
  removeLesson: (id: string, lessonId: string) =>
    change(id, "DELETE", `/${id}/lessons/${lessonId}`),

  updateRoutine: (
    id: string,
    kind: RoutineKind,
    patch: { enabled?: boolean; time?: string; timezone?: string },
  ) => change(id, "PATCH", `/${id}/routines/${kind}`, patch),
  runRoutine: (id: string, kind: RoutineKind) =>
    change(id, "POST", `/${id}/routines/${kind}/run`, {}),

  addScreen: (id: string, name: string) =>
    change<{ screenId: string }>(id, "POST", `/${id}/screens`, { name }),
  updateScreen: (
    id: string,
    screenId: string,
    patch: {
      name?: string;
      desktopPicture?: string | null;
      phonePicture?: string | null;
    },
  ) => change(id, "PATCH", `/${id}/screens/${screenId}`, patch),
  removeScreen: (id: string, screenId: string) =>
    change(id, "DELETE", `/${id}/screens/${screenId}`),
  updateMockup: (
    id: string,
    seriesId: string,
    patch: { turnedDown?: boolean; systemId?: string },
  ) => change(id, "PATCH", `/${id}/mockups/${seriesId}`, patch),

  saveCompetitors: (
    id: string,
    /** `readAt` of the table that was edited. The server refuses to save over a newer
        look at the competitors. */
    competitors: Pick<Competitors, "names" | "rows" | "readAt">,
  ) => change(id, "PUT", `/${id}/competitors`, competitors),

  createSystem: (input: { name: string; parentId: string | null }) =>
    change<{ system: DesignSystem }>(null, "POST", "/systems", input),
  updateSystem: (
    systemId: string,
    patch: {
      name?: string;
      rules?: string;
      /** Replaces what it sets itself. A value left out follows its parent again. */
      own?: Partial<SystemValues>;
    },
  ) => change(null, "PATCH", `/systems/${systemId}`, patch),
  removeSystem: (systemId: string) =>
    change(null, "DELETE", `/systems/${systemId}`),

  /** A key for Bolster's own server to send usage and bugs with. Shown once. */
  createDataKey: (name: string) =>
    change<{ key: string }>(null, "POST", "/keys", { name }),
  removeDataKey: (keyId: string) => change(null, "DELETE", `/keys/${keyId}`),
};
