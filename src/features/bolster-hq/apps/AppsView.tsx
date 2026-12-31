import { type ReactNode, useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { useMay } from "../lib/permissions";
import { useMods } from "../mods/useMods";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import { AddAppLauncher } from "./AddAppLauncher";
import { AddLinkDialog } from "./AddLinkDialog";
import { addAppsTo, useAddingTo } from "./addingTo";
import { AppCard, ModCard } from "./AppCard";
import { useAddToSidebar } from "./AppDialog";
import { AppsUnread } from "./AppNeeds";
import {
  APP_CATEGORIES,
  type AppCategory,
  BRAIN_SYNC_APP_IDS,
  PERSONAL_SCOPED_APP_IDS,
} from "./catalog";
import { type MarketApp, useMarket } from "./market";
import { closeAppsView, useApps } from "./useApps";

type Tab = "All apps" | "Featured" | "Mods" | AppCategory;
const TABS: Tab[] = ["All apps", "Featured", ...APP_CATEGORIES, "Mods"];

/* Apps & Integrations in Bolster HQ:
   - Opens on the Bolster App Mode multifunction command bar + quick-pin tool dock
     (`AddAppLauncher`) when pressing "+ Add app" in the sidebar.
   - Switches to the full two-column Integrations & App Marketplace when pressing
     "Integrations", "See all", or opening Apps & integrations from Settings. */
export function AppsView() {
  const pageMode = useApps((s) => s.pageMode);
  const [tab, setTab] = useState<Tab>("All apps");
  const [scopeFilter, setScopeFilter] = useState<
    "all" | "personal" | "brain" | "connected"
  >("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [addingStart, setAddingStart] = useState("");
  const mayEdit = useMay("sidebar");
  const add = useAddToSidebar();
  const folder = useAddingTo((s) => s.folder);
  useEffect(() => () => addAppsTo(null), []);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const brainSyncApps = useGovernanceStore((s) => s.brainSyncApps);
  const mods = useMods((s) => s.mods).filter((m) => m.live);
  const apps = useMarket();
  const loaded = useApps((s) => s.loaded);

  if (pageMode === "launcher") {
    return (
      <>
        <AddAppLauncher
          apps={apps}
          totalCount={apps.length + mods.length}
          onOpenMarketplace={(initialQuery = "") => {
            if (initialQuery) setQuery(initialQuery);
            useApps.setState({ pageMode: "marketplace" });
          }}
          onOpenAddWebsite={(initialUrl = "") => {
            setAddingStart(initialUrl);
            setAdding(true);
          }}
        />
        {adding && (
          <AddLinkDialog
            start={addingStart || query.trim()}
            onAdd={({ title, url }) => add({ name: title, url })}
            onClose={() => {
              setAdding(false);
              setAddingStart("");
            }}
          />
        )}
      </>
    );
  }

  const isIn = (app: MarketApp, t: Tab) =>
    t === "All apps" ||
    (t === "Featured" ? app.outside !== null : app.category === t);
  const count = (t: Tab) =>
    apps.filter((a) => isIn(a, t)).length +
    (t === "All apps" || t === "Mods" ? mods.length : 0);

  // A search looks everywhere, or people would take "not in this tab" for "not here".
  const wanted = query.trim().toLowerCase();
  const place = wanted ? "All apps" : tab;
  const matches = (...texts: (string | null | undefined)[]) =>
    texts.join(" ").toLowerCase().includes(wanted);
  const matchesScope = (a: MarketApp) => {
    if (scopeFilter === "personal") return PERSONAL_SCOPED_APP_IDS.has(a.id);
    if (scopeFilter === "brain") return BRAIN_SYNC_APP_IDS.has(a.id);
    if (scopeFilter === "connected")
      return Boolean(a.outside || a.item || brainSyncApps.includes(a.id));
    return true;
  };
  const shown = apps.filter(
    (a) =>
      isIn(a, place) &&
      matchesScope(a) &&
      matches(a.name, a.detail, a.also, a.category),
  );
  const modsShown =
    place === "All apps" || place === "Mods"
      ? mods.filter((m) =>
          matches(m.live?.manifest.name, m.live?.manifest.description),
        )
      : [];
  const own = shown.filter((a) => !a.category);
  const connectable = shown.filter((a) => a.outside);
  const websites = shown.filter((a) => a.category && !a.outside);
  // Until HQ knows what it can be connected to, nobody can say that there is nothing.
  const unknown = place === "Featured" && !loaded;

  return (
    <div className="h-full overflow-y-auto b-scroll">
      <div className="p-6 space-y-5 max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => useApps.setState({ pageMode: "launcher" })}
            className="b-btn b-btn-ghost -ml-2"
            title="Back to quick-pin launcher"
          >
            <FaIcon name="arrowLeft" className="w-3.5 h-3.5" />
            Back
          </button>
          <div className="mr-auto">
            <h1 className="b-h text-2xl">Apps</h1>
            <p className="text-sm" style={{ color: "var(--b-pitch-500)" }}>
              {folder
                ? `What you add goes in the folder “${folder.title}”.`
                : "Everything HQ is connected to, and the websites in everyone's sidebar."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              closeAppsView();
              useMods.getState().openPanel(null);
            }}
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="sparkles" className="w-3.5 h-3.5" />
            Add a Mod
          </button>
          {mayEdit && (
            <button
              type="button"
              onClick={() => {
                setAddingStart("");
                setAdding(true);
              }}
              className="b-btn b-btn-bolster"
            >
              <FaIcon name="plus" className="w-3.5 h-3.5" />
              Add a website
            </button>
          )}
          <button
            type="button"
            onClick={closeAppsView}
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="x" className="w-3 h-3" />
            Close
          </button>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-start gap-5">
          <aside className="md:sticky md:top-0 md:w-56 shrink-0 b-card p-2 space-y-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search apps…"
              aria-label="Search apps"
              className="b-input w-full px-3 py-1.5 text-sm"
            />
            <nav
              aria-label="App categories"
              className="flex md:flex-col gap-0.5 overflow-x-auto b-scroll"
            >
              {TABS.map((t) => {
                const active = !wanted && tab === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-current={active || undefined}
                    onClick={() => {
                      setTab(t);
                      setQuery("");
                    }}
                    className="shrink-0 flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-(--b-radius) text-sm text-left whitespace-nowrap b-hover-btn"
                    style={
                      active
                        ? {
                            background: "var(--b-nav-active-bg)",
                            color: "var(--b-nav-active-fg)",
                          }
                        : { color: "var(--b-pitch)" }
                    }
                  >
                    {t}
                    <span className="text-xs opacity-60">{count(t)}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <div className="flex-1 min-w-0 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex items-center p-0.5 rounded-full gap-0.5"
                style={{
                  background: "var(--b-cement-100)",
                  border: "1px solid var(--b-line-card)",
                }}
              >
                {(
                  [
                    ["all", "All integrations"],
                    ["connected", "Active & pinned"],
                    ["personal", "Personal scope"],
                    [
                      "brain",
                      `Brain sync (${brainSyncApps.length}/${BRAIN_SYNC_APP_IDS.size})`,
                    ],
                  ] as const
                ).map(([key, label]) => {
                  const active = scopeFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setScopeFilter(key)}
                      className="px-3 py-1 rounded-full text-xs font-medium transition"
                      style={
                        active
                          ? {
                              background: "var(--b-white)",
                              color: "var(--b-pitch)",
                              boxShadow: "var(--b-shadow-sm)",
                            }
                          : { color: "var(--b-pitch-600)" }
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <span
                className="text-xs tabular-nums"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {shown.length} of {apps.length} integrations
              </span>
            </div>
            <AppsUnread />
            <Section title="Works with HQ" show={connectable.length > 0}>
              {connectable.map((a) => (
                <AppCard key={a.id} app={a} />
              ))}
            </Section>
            <Section title="Added by your team" show={own.length > 0}>
              {own.map((a) => (
                <AppCard key={a.id} app={a} />
              ))}
            </Section>
            <Section title="Mods" show={modsShown.length > 0}>
              {modsShown.map((m) => (
                <ModCard
                  key={m.id}
                  mod={m}
                  onOpen={() => openSettings("mods")}
                />
              ))}
            </Section>
            <Section
              title={place === "All apps" ? "Websites" : place}
              note={`${websites.length} ${websites.length === 1 ? "app" : "apps"}`}
              show={websites.length > 0}
            >
              {websites.map((a) => (
                <AppCard key={a.id} app={a} />
              ))}
            </Section>

            {shown.length + modsShown.length === 0 && !unknown && (
              <div className="b-card p-8 text-center space-y-3 text-sm">
                <p style={{ color: "var(--b-pitch-500)" }}>
                  {wanted
                    ? `No apps match "${query.trim()}".`
                    : tab === "Mods"
                      ? "No mods are published yet."
                      : "Nothing here yet."}
                </p>
                {wanted && mayEdit && (
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="b-btn b-btn-secondary"
                  >
                    Add it as a website
                  </button>
                )}
                {!wanted && tab === "Mods" && (
                  <button
                    type="button"
                    onClick={() => {
                      closeAppsView();
                      useMods.getState().openPanel(null);
                    }}
                    className="b-btn b-btn-bolster"
                  >
                    <FaIcon name="sparkles" className="w-3.5 h-3.5" />
                    Add a Mod
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {adding && (
        <AddLinkDialog
          start={addingStart || query.trim()}
          onAdd={({ title, url }) => add({ name: title, url })}
          onClose={() => {
            setAdding(false);
            setAddingStart("");
          }}
        />
      )}
    </div>
  );
}

function Section({
  title,
  note,
  show,
  children,
}: {
  title: string;
  note?: string;
  show: boolean;
  children: ReactNode;
}) {
  if (!show) return null;
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="b-h text-base">{title}</h2>
        {note && (
          <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {note}
          </span>
        )}
      </div>
      {/* As many beside each other as there is room for, not by the width of the window:
          with Customize open beside it, the names were cut off. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
        {children}
      </div>
    </section>
  );
}
