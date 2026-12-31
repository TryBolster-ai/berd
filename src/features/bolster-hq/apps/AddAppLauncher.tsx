import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import boltonHeadUrl from "../assets/bolton-head.svg";
import {
  openWorkspaceTab,
  useWorkspaceBrowser,
} from "../browser/useWorkspaceBrowser";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { HqMark } from "../components/HqMark";
import { useDatabases } from "../databases/useDatabases";
import { useMarketing } from "../marketing/useMarketing";
import { useSocial } from "../social/useSocial";
import { makeNew } from "../files/drive/actions";
import { useOffice } from "../files/hasOffice";
import type { NewFileKind } from "../files/types";
import { dmThreadKey } from "../lib/directMessages";
import { useMay } from "../lib/permissions";
import { useMods } from "../mods/useMods";
import { openAllProducts } from "../products/useProducts";
import { canUserSeeAgent, useBolsterHqStore } from "../store/useBolsterHqStore";
import { useAddingTo } from "./addingTo";
import { useAddToSidebar } from "./AppDialog";
import { AppLogo } from "./AppLogo";
import type { MarketApp } from "./market";
import { closeAppsView, openApp } from "./useApps";
import { webAddress } from "./webAddress";

/** Curated top tools shown in the quick-pin dock before typing a search, matching Bolster's
    App Mode dock alongside HQ's core engineering & workspace integrations. */
const FEATURED_DOCK_IDS = [
  "github",
  "bolster",
  "quickbooks",
  "companycam",
  "hover",
  "abc-supply",
  "autodesk-construction",
  "gmail",
  "google-drive",
  "google-calendar",
  "outlook-mail",
  "outlook-calendar",
  "slack",
  "microsoft-teams",
  "dropbox",
  "zapier",
  "jobtread",
  "buildertrend",
  "procore",
  "coconstruct",
  "knowify",
  "houzz-pro",
  "notion",
];

function shortName(name: string): string {
  return name.replace("Autodesk Construction Cloud", "Autodesk");
}

function hostTitleFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, "");
    const stem = host.split(".")[0] ?? host;
    return stem.charAt(0).toUpperCase() + stem.slice(1);
  } catch {
    return url;
  }
}

/** Normalizes a typed website or localhost address into a full URL. */
function normalizeLauncherUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(s)) {
    return `http://${s}`;
  }
  return webAddress(s);
}

/** Official Bolton head artwork for the Ask Bolton quick-action button. */
function BoltonHeadIcon() {
  return (
    <img
      src={boltonHeadUrl}
      alt=""
      aria-hidden="true"
      className="h-9 w-9 object-contain"
    />
  );
}

/** Bolster App Mode multifunction command bar + quick-pin tool dock (`AddTabModal.vue` ported
    natively to Bolster HQ). Lets people ask Bolton anything, search 230+ tools, enter any
    website URL with one-click sidebar pinning and split-screen support, or jump into the
    full Integrations Marketplace. */
export function AddAppLauncher({
  apps,
  totalCount,
  onOpenMarketplace,
}: {
  apps: MarketApp[];
  totalCount: number;
  onOpenMarketplace: (initialQuery?: string) => void;
  onOpenAddWebsite?: (initialUrl?: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [pinOnAdd, setPinOnAdd] = useState(true);
  const [openSplit, setOpenSplit] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const mayEdit = useMay("sidebar");
  const mayConnect = useMay("admin");
  const unread = useBolsterHqStore((s) => !s.isOnline);
  const add = useAddToSidebar();
  const remove = useBolsterHqStore((s) => s.removeSidebarItem);
  const folder = useAddingTo((s) => s.folder);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const trimmed = query.trim();
  const looksLikeUrl = useMemo(
    () =>
      Boolean(
        trimmed &&
          !trimmed.includes(" ") &&
          (/^https?:\/\//i.test(trimmed) ||
            /^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(trimmed) ||
            /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)),
      ),
    [trimmed],
  );

  const dockApps = useMemo(() => {
    if (trimmed && !looksLikeUrl) {
      const q = trimmed.toLowerCase();
      return apps
        .filter((a) =>
          [a.name, a.detail, a.also, a.category ?? ""]
            .join(" ")
            .toLowerCase()
            .includes(q),
        )
        .slice(0, 23);
    }
    const byKey = new Map<string, MarketApp>();
    for (const app of apps) {
      byKey.set(app.id, app);
      if (app.site?.catalogId) byKey.set(app.site.catalogId, app);
    }
    const picked: MarketApp[] = [];
    for (const id of FEATURED_DOCK_IDS) {
      const hit = byKey.get(id);
      if (hit && !picked.includes(hit)) picked.push(hit);
    }
    for (const app of apps) {
      if (picked.length >= 23) break;
      if (!picked.includes(app) && app.site) picked.push(app);
    }
    return picked;
  }, [apps, looksLikeUrl, trimmed]);

  const askHqAgent = (promptText: string) => {
    const state = useBolsterHqStore.getState();
    const visibleAgents = state.agents.filter((a) =>
      canUserSeeAgent(a, state.currentUserId),
    );
    const target =
      visibleAgents.find((a) => a.id === "ceo") ??
      visibleAgents.find((a) => a.id === "coder") ??
      visibleAgents[0];
    if (!target) {
      closeAppsView();
      return;
    }
    const dmId = `agent:${target.id}`;
    state.openDm(dmId);
    if (promptText.trim()) {
      void state.sendText(
        dmThreadKey(dmId, state.currentUserId),
        promptText.trim(),
      );
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (!trimmed) return;

    if (looksLikeUrl) {
      const normalized = normalizeLauncherUrl(trimmed);
      if (!normalized) {
        setErrorMsg("Enter a valid domain or web address.");
        return;
      }
      const title = hostTitleFromUrl(normalized);
      // Browser tabs typed via the address bar default to private (only visible to the creator).
      if (pinOnAdd) {
        add({
          name: title,
          url: normalized,
          isPrivate: true,
          authScope: "user",
        });
      }
      const pinnedItem = useBolsterHqStore
        .getState()
        .sidebarItems.find((i) => i.kind === "link" && i.url === normalized);
      openWorkspaceTab(
        {
          id: pinnedItem?.id ?? `url:${normalized}`,
          title: pinnedItem?.title ?? title,
          url: normalized,
          appId: pinnedItem?.appId,
          sidebarItemId: pinnedItem?.id,
        },
        openSplit ? "split" : "full",
      );
      setQuery("");
      return;
    }

    // Exact app name match opens or pins that app directly.
    const exactApp = apps.find(
      (a) => a.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (exactApp) {
      handleTilePress(exactApp);
      return;
    }

    // Natural-language prompt goes straight to an HQ agent, just like Ask Bolton.
    setQuery("");
    askHqAgent(trimmed);
  };

  const handleSplitViewAction = () => {
    const browser = useWorkspaceBrowser.getState();
    const existing = browser.activeTab ?? browser.recentTabs[0];
    if (existing) {
      browser.openTab(existing, "split");
      return;
    }
    // Fall back to the first pinned link in the sidebar if one exists.
    const firstLink = useBolsterHqStore
      .getState()
      .sidebarItems.find((i) => i.kind === "link" && !i.hidden && i.url);
    if (firstLink?.url) {
      const url = webAddress(firstLink.url);
      if (url) {
        openWorkspaceTab(
          {
            id: firstLink.id,
            title: firstLink.title || hostTitleFromUrl(url),
            url,
            appId: firstLink.appId,
            sidebarItemId: firstLink.id,
          },
          "split",
        );
        return;
      }
    }
    // Otherwise enable Split screen mode and focus the URL bar.
    setOpenSplit(true);
    inputRef.current?.focus();
    toast.message("Split screen on — enter a website or pick a tool below");
  };

  const toggleAppPin = (app: MarketApp) => {
    if (!mayEdit || !app.site) return;
    if (app.item) {
      remove(app.item.id);
      toast.message(`Removed ${app.name} from sidebar`);
    } else {
      add(app.site);
    }
  };

  const handleTilePress = (app: MarketApp) => {
    // Unconnected native HQ integrations open their Connect window first.
    if (app.outside && app.outside.connections.length === 0) {
      if (mayConnect) {
        openApp(app.id);
      } else {
        toast.message(`Ask an admin to connect ${app.name}`);
      }
      return;
    }
    if (!app.item && pinOnAdd && mayEdit && app.site) {
      // Apps & integrations default to public (company-wide). Non-AI, non-GitHub
      // integrations default to company-wide Vault auth scope when connected.
      const isSpecialAuth = app.id === "github" || app.category === "AI";
      add({
        ...app.site,
        isPrivate: false,
        authScope: isSpecialAuth ? "user" : "company",
      });
    }
    if (app.site) {
      const pinnedItem = useBolsterHqStore
        .getState()
        .sidebarItems.find((i) => i.kind === "link" && i.url === app.site?.url);
      openWorkspaceTab(
        {
          id: pinnedItem?.id ?? `app:${app.id}`,
          title: app.name,
          url: app.site.url,
          appId: app.logo,
          sidebarItemId: pinnedItem?.id ?? app.item?.id,
        },
        openSplit ? "split" : "full",
      );
    } else if (app.outside) {
      openApp(app.id);
    }
  };

  return (
    <div
      className="relative h-full overflow-y-auto b-scroll px-6 py-10 flex flex-col items-center"
      style={{ background: "var(--b-white)", color: "var(--b-pitch)" }}
    >
      {/* Subtle Arc-style radial ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(620px circle at 50% 34%, rgba(233, 245, 24, 0.08), rgba(128, 128, 128, 0.04) 45%, transparent 72%)",
        }}
      />

      {/* Top-right Close button */}
      <button
        type="button"
        onClick={closeAppsView}
        className="absolute right-5 top-4 z-10 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium b-hover-btn transition"
        style={{
          border: "1px solid var(--b-line-card)",
          background: "var(--b-cement-100)",
          color: "var(--b-pitch)",
        }}
      >
        <FaIcon name="x" className="w-3 h-3" />
        Close
      </button>

      {/* Centered Launcher Canvas */}
      <div className="relative z-10 my-auto flex w-full max-w-2xl flex-col items-center">
        <span
          className="mb-6 inline-flex h-10 w-10 items-center justify-center rounded-xl shadow-sm"
          style={{ background: "var(--b-yellow)" }}
        >
          <HqMark size={24} />
        </span>

        {folder && (
          <p
            className="mb-3 text-xs font-medium"
            style={{ color: "var(--b-pitch-600)" }}
          >
            What you add goes in the folder “{folder.title}”.
          </p>
        )}

        {/* Multifunction Command & Search Bar */}
        <form className="w-full" onSubmit={handleSubmit}>
          <div
            className="w-full rounded-2xl p-3.5 transition"
            style={{
              background: "var(--b-cement-100)",
              border: "1px solid var(--b-line-card)",
              boxShadow: "var(--b-shadow-md)",
            }}
          >
            <div className="flex items-center gap-3 px-1">
              <FaIcon
                name={looksLikeUrl ? "globe" : "search"}
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--b-pitch-500)" }}
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                spellCheck={false}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (errorMsg) setErrorMsg("");
                }}
                aria-label="Ask Bolton anything, search tools, or enter a website"
                placeholder="Ask Bolton anything, search tools, or enter a website…"
                className="min-w-0 flex-1 bg-transparent py-1 text-[15px] outline-none [box-shadow:none]"
                style={{ color: "var(--b-pitch)" }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="b-icon-btn b-icon-btn-sm"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  <FaIcon name="x" className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                {(mayEdit || looksLikeUrl) && (
                  <label
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition b-hover-btn"
                    style={{
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch)",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={pinOnAdd}
                      onChange={(e) => setPinOnAdd(e.target.checked)}
                      className="rounded"
                      style={{ accentColor: "var(--b-check)" }}
                    />
                    {looksLikeUrl
                      ? "Pin to sidebar (private)"
                      : "Pin to sidebar"}
                  </label>
                )}
                <label
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition b-hover-btn"
                  style={{
                    background: "var(--b-cement-200)",
                    color: "var(--b-pitch)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={openSplit}
                    onChange={(e) => setOpenSplit(e.target.checked)}
                    className="rounded"
                    style={{ accentColor: "var(--b-check)" }}
                  />
                  Split screen
                </label>
              </div>

              <button
                type="submit"
                disabled={!trimmed}
                aria-label={looksLikeUrl ? "Open website" : "Submit"}
                title={looksLikeUrl ? "Open website" : "Ask Bolton"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full transition disabled:opacity-35"
                style={
                  trimmed
                    ? { background: "var(--b-bolster)", color: "#111111" }
                    : {
                        background: "var(--b-cement-200)",
                        color: "var(--b-pitch-500)",
                      }
                }
              >
                <FaIcon name="arrowUp" className="w-3 h-3" />
              </button>
            </div>
          </div>
          {errorMsg && (
            <p
              className="mt-2 text-center text-xs"
              style={{ color: "var(--b-danger-ink)" }}
            >
              {errorMsg}
            </p>
          )}
        </form>

        {/* Quick Action Icons — Ask Bolton, Split View, Integrations */}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-12">
          <button
            type="button"
            onClick={() => askHqAgent("")}
            className="group flex flex-col items-center gap-2 transition"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <span className="flex h-9 w-9 items-center justify-center transition group-hover:scale-110">
              <BoltonHeadIcon />
            </span>
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Ask Bolton
            </span>
          </button>

          <button
            type="button"
            aria-label="Split View"
            onClick={handleSplitViewAction}
            className="group flex flex-col items-center gap-2 transition"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <span
              className="flex h-9 w-9 items-center justify-center rounded-xl transition group-hover:scale-110"
              style={
                openSplit
                  ? {
                      background: "var(--b-cement-200)",
                      border: "1px solid var(--b-focus)",
                    }
                  : undefined
              }
            >
              <FaIcon
                name="panelRight"
                className="w-5 h-5"
                style={{ color: "var(--b-pitch-600)" }}
              />
            </span>
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Split View
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenMarketplace(looksLikeUrl ? "" : trimmed)}
            className="group flex flex-col items-center gap-2 transition"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <span className="flex h-9 w-9 items-center justify-center transition group-hover:scale-110">
              <FaIcon
                name="grid"
                className="w-5 h-5"
                style={{ color: "var(--b-pitch-600)" }}
              />
            </span>
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Integrations
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              closeAppsView();
              useMods.getState().openPanel(null);
            }}
            className="group flex flex-col items-center gap-2 transition"
            style={{ color: "var(--b-pitch-600)" }}
            title="Build a custom Mod for Bolster HQ"
          >
            <span className="flex h-9 w-9 items-center justify-center transition group-hover:scale-110">
              <FaIcon
                name="sparkles"
                className="w-5 h-5"
                style={{ color: "var(--b-pitch-600)" }}
              />
            </span>
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Add a Mod
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              closeAppsView();
              useDatabases.getState().setAddDialogOpen(true);
            }}
            className="group flex flex-col items-center gap-2 transition"
            style={{ color: "var(--b-pitch-600)" }}
            title="Connect a MySQL, PostgreSQL, DynamoDB, Redis, or SQLite database"
          >
            <span className="flex h-9 w-9 items-center justify-center transition group-hover:scale-110">
              <FaIcon
                name="database"
                className="w-5 h-5"
                style={{ color: "var(--b-pitch-600)" }}
              />
            </span>
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Add a Database
            </span>
          </button>
        </div>

        {/* Create new strip — quick access to HQ creation actions right above sidebar tools */}
        {!trimmed && (
          <div className="mt-8 w-full">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Create new
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { label: "Page", icon: "fileText", fileKind: "page" },
                  ...(useOffice.getState().isThere
                    ? ([
                        {
                          label: "Document",
                          icon: "fileWord",
                          fileKind: "document",
                        },
                        {
                          label: "Spreadsheet",
                          icon: "fileExcel",
                          fileKind: "sheet",
                        },
                        {
                          label: "Slides",
                          icon: "filePowerpoint",
                          fileKind: "slides",
                        },
                      ] as const)
                    : []),
                  { label: "Database", icon: "table", fileKind: "database" },
                  { label: "Folder", icon: "folderPlus", fileKind: "folder" },
                ] as ReadonlyArray<{
                  label: string;
                  icon: FaIconName;
                  fileKind: NewFileKind;
                }>
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    closeAppsView();
                    void makeNew(item.fileKind, { parentId: null });
                  }}
                  className="b-card inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-(--b-cement-100)"
                  style={{ color: "var(--b-pitch)" }}
                >
                  <FaIcon
                    name={item.icon}
                    className="w-3.5 h-3.5"
                    style={{ color: "var(--b-pitch-600)" }}
                  />
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  closeAppsView();
                  openAllProducts();
                }}
                className="b-card inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-(--b-cement-100)"
                style={{ color: "var(--b-pitch)" }}
              >
                <FaIcon
                  name="box"
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--b-pitch-600)" }}
                />
                Product
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAppsView();
                  useMarketing.getState().setAddDialogOpen(true);
                }}
                className="b-card inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-(--b-cement-100)"
                style={{ color: "var(--b-pitch)" }}
              >
                <FaIcon
                  name="bolt"
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--b-pitch-600)" }}
                />
                Marketing
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAppsView();
                  useSocial.getState().setAddDialogOpen(true);
                }}
                className="b-card inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-(--b-cement-100)"
                style={{ color: "var(--b-pitch)" }}
              >
                <FaIcon
                  name="send"
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--b-pitch-600)" }}
                />
                Social
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuery("https://");
                  inputRef.current?.focus();
                }}
                className="b-card inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-(--b-cement-100)"
                style={{ color: "var(--b-pitch)" }}
              >
                <FaIcon
                  name="globe"
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--b-pitch-600)" }}
                />
                Website
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAppsView();
                  useMods.getState().openPanel(null);
                }}
                className="b-card inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:bg-(--b-cement-100)"
                style={{ color: "var(--b-pitch)" }}
              >
                <FaIcon
                  name="sparkles"
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--b-pitch-600)" }}
                />
                Mini-app / Mod
              </button>
            </div>
          </div>
        )}

        {/* Pin tools to your sidebar Grid */}
        <div className="mt-7 w-full">
          <div className="mb-3 flex items-center justify-between px-1">
            <span
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {trimmed && !looksLikeUrl
                ? `Matching tools (${dockApps.length})`
                : "Pin tools to your sidebar"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {dockApps.map((app) => {
              const pinned = Boolean(app.item);
              const connected = Boolean(app.outside?.connections.length);
              const subtitle = pinned
                ? "Added"
                : connected
                  ? "Connected"
                  : app.outside
                    ? "Integration"
                    : "In-app";
              return (
                <div
                  key={app.id}
                  className="b-card relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition hover:bg-(--b-cement-100)"
                  style={
                    pinned ? { background: "var(--b-cement-100)" } : undefined
                  }
                >
                  <AppLogo appId={app.logo} name={app.name} size={28} />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => handleTilePress(app)}
                      className="block w-full truncate text-left text-xs font-medium after:absolute after:inset-0"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {shortName(app.name)}
                    </button>
                    <div
                      className="truncate text-[10px]"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {subtitle}
                    </div>
                  </div>
                  {mayEdit && !unread && app.site && (
                    <button
                      type="button"
                      aria-pressed={pinned}
                      aria-label={
                        pinned
                          ? `Unpin ${app.name} from sidebar`
                          : `Pin ${app.name} to sidebar`
                      }
                      title={pinned ? "Remove from sidebar" : "Pin to sidebar"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleAppPin(app);
                      }}
                      className="relative z-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition"
                      style={
                        pinned
                          ? {
                              background: "var(--b-bolster)",
                              border: "1px solid var(--b-bolster)",
                              color: "#111111",
                            }
                          : {
                              border: "1px solid var(--b-line-input)",
                              background: "transparent",
                              color: "transparent",
                            }
                      }
                    >
                      <FaIcon name="check" className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => onOpenMarketplace(looksLikeUrl ? "" : trimmed)}
              className="b-card flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition hover:bg-(--b-cement-100)"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                style={{
                  background: "var(--b-cement-200)",
                  color: "var(--b-pitch)",
                }}
              >
                <FaIcon name="grid" className="w-3 h-3" />
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className="truncate text-xs font-semibold"
                  style={{ color: "var(--b-pitch)" }}
                >
                  See all
                </div>
                <div
                  className="truncate text-[10px]"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {totalCount}+ apps →
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
