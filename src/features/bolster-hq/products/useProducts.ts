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
  CodingStart,
  Competitors,
  DeployTargetChoice,
  DeployTargetKind,
  DesignSystem,
  HealthTab,
  Mockup,
  Product,
  ProductDetail,
  ProductRepo,
  ProductsHome,
  ProductTab,
  ReleaseTarget,
  RoutineKind,
  SystemValues,
  UserFlow,
  UxReviewState,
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

/* During an update an older server can answer, which knows no agents, no deep changes and
   nobody who codes themselves. The screens may count on all of them. */
const NO_SETTINGS = { deepLimitUsd: 40, agents: {} };
const NO_CODING = { coding: 0 };
const NOT_HQ = { isHq: false };
const NO_CHOICE = { deep: false, agents: {} };
const NOT_CODED = {
  coder: null,
  seenAt: null,
  branch: null,
  sha: null,
  mergedBy: null,
};
/** The server says that a change somebody codes is being built, because an app from before
    people could code here went down over a word it did not know. When that computer was last
    seen is only there for those. */
const filledChange = (change: Change): Change => {
  const all = { ...NO_CHOICE, ...NOT_CODED, ...change };
  return all.seenAt ? { ...all, status: "coding" } : all;
};
const filledProduct = (product: Product): Product => ({
  ...NO_CODING,
  ...product,
  settings: { ...NO_SETTINGS, ...product.settings },
  repos: product.repos.map((repo) => ({ ...NOT_HQ, ...repo })),
});
const filled = <T extends Pick<ProductDetail, "product" | "changes">>(
  detail: T,
): T => ({
  ...detail,
  product: filledProduct(detail.product),
  changes: detail.changes.map(filledChange),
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

/** What is open under Products: every product, all requests & builds, the design systems, or one product. */
export type ProductsPlace =
  | { page: "all" }
  | { page: "requests"; requestId?: string }
  | { page: "systems"; systemId?: string }
  | {
      page: "product";
      productId: string;
      tab: ProductTab;
      healthTab: HealthTab;
      /** A change opened in full, over the Work tab. */
      changeId?: string;
      /** A change opened on the Code tab, to be coded there. Without one that tab shows
          how to begin and what is under way. Unlike the others it stays while the person
          looks at another tab or another part of HQ, because an agent may be at work in
          it: whoever looked something up under Design used to come back to the start. */
      codingId?: string;
      /** A mock-up series selected on the canvas. */
      seriesId?: string;
      settings?: boolean;
    };

export type DirectoryFilter = "all" | "needs_you" | "active" | "setup";

interface ProductsState {
  home: ProductsHome | null;
  details: Record<string, ProductDetail>;
  place: ProductsPlace;
  error: string;
  directoryFilter: DirectoryFilter;
  directorySearch: string;
  setDirectoryFilter: (filter: DirectoryFilter) => void;
  setDirectorySearch: (search: string) => void;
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
  directoryFilter: "all",
  directorySearch: "",
  setDirectoryFilter: (directoryFilter) => set({ directoryFilter }),
  setDirectorySearch: (directorySearch) => set({ directorySearch }),
  refreshHome: async () => {
    try {
      const home = await call<ProductsHome>("GET", "");
      set({
        home: { ...home, products: home.products.map(filledProduct) },
        error: "",
      });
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

/** Whether people can change its code from HQ. That needs a repo and nothing else: no
    product manager, no setup and no AI account, because those are for what HQ does by
    itself. The server decides the same. */
export const mayBeCoded = ({ repos }: Pick<Product, "repos">) =>
  repos.some((repo) => repo.access === "change");

/** Whether it stands in the sidebar and in Stuff without anyone looking for it. The
    others are one click away under All products, or a long list would push the channels
    off the screen. HQ itself is always there, because everybody in it can have a wish. */
export const isListed = ({ stage, coding, repos }: Product) =>
  stage !== "off" || coding > 0 || repos.some((repo) => repo.isHq);

/** Where a product opens that was not open yet: Overview (which also holds inline Setup
    until complete), or Build when code can be changed and setup hasn't started. */
function opensOn(productId: string): ProductTab {
  const product = useProducts
    .getState()
    .home?.products.find((p) => p.id === productId);
  if (product?.stage === "on" || product?.stage === "setup") return "health";
  return product?.stage === "off" && mayBeCoded(product) ? "code" : "health";
}

const show = (place: ProductsPlace) => {
  useProducts.setState({ place });
  useBolsterHqStore.getState().switchView("product");
};

/** Goes to a product, on the tab that was open there unless another is named, and with the
    conversation that was open on the Code tab. */
export function openProduct(
  productId: string,
  to: Partial<Omit<Extract<ProductsPlace, { page: "product" }>, "page">> = {},
) {
  const { place } = useProducts.getState();
  const same = place.page === "product" && place.productId === productId;
  show({
    page: "product",
    productId,
    tab: same ? place.tab : opensOn(productId),
    healthTab: same ? place.healthTab : "usage",
    codingId: same ? place.codingId : undefined,
    ...to,
  });
}
export const openAllProducts = () => show({ page: "all" });
export const openAllRequests = (requestId?: string) =>
  show({ page: "requests", requestId });
export const openSystems = (systemId?: string) => {
  useProducts.setState({ place: { page: "systems", systemId } });
  useBolsterHqStore.getState().openSettings("systems");
};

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

type RepoInput = Omit<ProductRepo, "id" | "isHq">;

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
  createReleaseTarget: (
    id: string,
    input: {
      repoId?: string;
      name?: string;
      fromBranch?: string;
      endpointUrl?: string;
    } = {},
  ) =>
    change<{ target: ReleaseTarget; nextReleaseNumber: number }>(
      id,
      "POST",
      `/${id}/release-targets`,
      input,
    ),
  removeReleaseTarget: (id: string, targetId: string) =>
    change<{ ok: boolean }>(
      id,
      "DELETE",
      `/${id}/release-targets/${encodeURIComponent(targetId)}`,
    ),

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
  upsertUserFlow: (
    id: string,
    flow: Partial<Omit<UserFlow, "updatedAt" | "updatedBy">> & { name: string },
  ) => change<{ flow: UserFlow }>(id, "POST", `/${id}/user-flows`, flow),
  removeUserFlow: (id: string, flowId: string) =>
    change<{ ok: boolean }>(
      id,
      "DELETE",
      `/${id}/user-flows/${encodeURIComponent(flowId)}`,
    ),
  recordUxReview: (change_: Change, review: Partial<UxReviewState>) =>
    change<{ uxReview: UxReviewState }>(
      change_.productId,
      "POST",
      `/changes/${change_.id}/ux-review`,
      review,
    ),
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
  renameChange: (change_: Change, title: string) =>
    change(change_.productId, "PATCH", `/changes/${change_.id}`, { title }),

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

  /** A change that a person codes on their own computer, without a plan. `harness` is the
      agent they do it with. The first repo that may be changed is taken when none is
      named.

      `attempt` is an id made here for one press of Start, and sent again with the same wish
      until an answer came. When the answer got lost, that gives the change that was made
      then and not a second one. Another wish needs another id. */
  startCode: (
    id: string,
    input: {
      title: string;
      harness: string;
      repoId?: string;
      attempt?: string;
    },
  ) => change<CodingStart>(id, "POST", `/${id}/code`, input),
  /** The same for a change there is already: a plan, one that stopped, a finished one, or
      one somebody else is on, who then loses it. */
  codeChange: (
    change_: Change,
    on: { harness: string; repoId?: string; reopen?: boolean },
  ) =>
    change<CodingStart>(
      change_.productId,
      "POST",
      `/changes/${change_.id}/code`,
      on,
    ),
  /** Says that this computer is still at it. It comes often and everybody is told of it
      anyway, so nothing is read again here. When somebody else has the change by now, the
      `code` of the `HqServerError` says how that came about. */
  codeStep: async (changeId: string, step: { claim: string; text: string }) => {
    await call<unknown>("POST", `/changes/${changeId}/code/step`, step);
  },
  /** Commits and pushes workspace changes directly through Bolster HQ's GitHub connection
      (or opens the pull request when `sha` was already pushed). `title` and `what` can be
      read by anybody on GitHub. Safe to repeat. */
  sendCode: (
    change_: Change,
    work: {
      claim: string;
      sha?: string;
      baseSha?: string;
      parentSha?: string;
      workspaceFiles?: Array<{
        path: string;
        action: "upsert" | "delete";
        encoding?: "utf8" | "base64";
        content?: string;
        executable?: boolean;
      }>;
      title: string;
      what: string;
      tryIt?: string;
      mergeWhenReady?: boolean;
      mergeNow?: boolean;
      deployTarget?: DeployTargetChoice;
      uxTest?: boolean;
      autoHeal?: boolean;
    },
  ) =>
    change<{
      changeId: string;
      prNumber: number;
      prUrl: string;
      sha?: string;
      deployedBranch?: string;
      deployedTarget?: DeployTargetKind;
      deployedUrl?: string;
      rolledUpTo?: string[];
      uxReview?: UxReviewState;
      uxReviewPrompt?: string;
    }>(change_.productId, "POST", `/changes/${change_.id}/send`, work),
  /** Pulls the newest base branch into a managed zero-Git workspace by 3-way merging
      local edits on the server and updating the change's remote branch. */
  syncWork: (
    change_: Change,
    body: {
      claim: string;
      baseSha?: string;
      parentSha?: string;
      workspaceFiles: Array<{
        path: string;
        action: "upsert" | "delete";
        encoding?: "utf8" | "base64";
        content?: string;
        executable?: boolean;
      }>;
    },
  ) =>
    change<{
      upToDate: boolean;
      synced: boolean;
      baseSha: string;
      branchSha: string;
      upstreamFilesChanged: number;
      conflicts: string[];
    }>(change_.productId, "POST", `/changes/${change_.id}/sync`, body),
  /** Merges exactly the version that is on the screen. `anyway` is the person's second
      yes, which the server wants when a check did not pass. */
  merge: async (change_: Change, { anyway }: { anyway?: boolean } = {}) => {
    await change<unknown>(
      change_.productId,
      "POST",
      `/changes/${change_.id}/merge`,
      { sha: change_.sha, ...(anyway && { anyway }) },
    );
  },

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
};
