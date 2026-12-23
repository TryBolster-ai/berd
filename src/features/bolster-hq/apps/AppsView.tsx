import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../components/FaIcon";
import { useSidebarItems } from "../components/sidebar/WorkspaceSidebar";
import { newId } from "../lib/ids";
import { useMay } from "../lib/permissions";
import { lastPlace } from "../lib/sidebarLayout";
import type { HqMod } from "../mods/types";
import { useMods } from "../mods/useMods";
import { openExternalUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidebarItem } from "../types";
import { ConnectDialog } from "../workflows/ConnectionsPanel";
import type { Connector } from "../workflows/types";
import { useWorkflows } from "../workflows/useWorkflows";
import { AddLinkDialog } from "./AddLinkDialog";
import { AppLogo } from "./AppLogo";
import { APP_CATEGORIES, type AppCategory, CATALOG } from "./catalog";

type Tab = "All apps" | "Featured" | "Mods" | AppCategory;
const TABS: Tab[] = ["All apps", "Featured", ...APP_CATEGORIES, "Mods"];

/** The tab a tool HQ really works with is also listed under. */
const tabOf = (connector: Connector): AppCategory =>
  CATALOG.find((a) => a.id === connector.id)?.category ?? "Automation";

/* The marketplace, laid out like Bolster's: tabs on the left, apps on the right.

   Three kinds of thing sit side by side. Tools HQ really works with are connected
   for workflows. Apps are links to a website, put in everyone's sidebar. Mods are
   changes to HQ that people here have published. Each says which it is, so nobody
   adds a link expecting its data to arrive. */
export function AppsView() {
  const [tab, setTab] = useState<Tab>("All apps");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [connecting, setConnecting] = useState<Connector | null>(null);

  const items = useSidebarItems();
  const mayEdit = useMay("sidebar");
  const change = useBolsterHqStore((s) => s.changeSidebar);
  const remove = useBolsterHqStore((s) => s.removeSidebarItem);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const allMods = useMods((s) => s.mods);
  const { connectors, connections, refresh } = useWorkflows();
  useEffect(() => {
    // Offline, the apps are still there to add.
    refresh().catch(() => {});
  }, [refresh]);

  const links = items.filter((i) => i.kind === "link");
  const wanted = query.trim().toLowerCase();
  const matches = (...texts: (string | undefined)[]) =>
    texts.join(" ").toLowerCase().includes(wanted);

  const lists = useMemo(() => {
    const mods = allMods.filter((m) => m.live);
    const native = connectors.filter((c) => c.connection);
    const inTab = (t: Tab) => ({
      native: native.filter(
        (c) => t === "All apps" || t === "Featured" || tabOf(c) === t,
      ),
      apps:
        t === "Featured" || t === "Mods"
          ? []
          : CATALOG.filter((a) => t === "All apps" || a.category === t),
      mods: t === "All apps" || t === "Mods" ? mods : [],
    });
    return new Map(TABS.map((t) => [t, inTab(t)]));
  }, [connectors, allMods]);
  const count = (t: Tab) => {
    const l = lists.get(t);
    return l ? l.native.length + l.apps.length + l.mods.length : 0;
  };

  // A search looks everywhere, or people would take "not in this tab" for "not here".
  const shown = lists.get(wanted ? "All apps" : tab);
  const nativeShown =
    shown?.native.filter((c) => matches(c.name, c.description)) ?? [];
  const appsShown =
    shown?.apps.filter((a) => matches(a.name, a.tagline, a.category)) ?? [];
  const modsShown =
    shown?.mods.filter((m) =>
      matches(m.live?.manifest.name, m.live?.manifest.description),
    ) ?? [];
  const customShown =
    wanted || tab === "All apps"
      ? links.filter((l) => !l.appId && matches(l.title, l.url))
      : [];
  const nothing =
    !nativeShown.length &&
    !appsShown.length &&
    !modsShown.length &&
    !customShown.length;

  const add = (app: { title: string; url: string; appId?: string }) => {
    const item: SidebarItem = {
      ...app,
      id: newId("link"),
      kind: "link",
      position: lastPlace(items),
      hidden: false,
    };
    change([{ item, patch: {} }]);
    toast.success(`${app.title} is in everyone's sidebar`);
  };

  return (
    <div className="h-full overflow-y-auto b-scroll">
      <div className="p-6 space-y-5 max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h1 className="b-h text-2xl">Apps</h1>
            <p className="text-sm" style={{ color: "var(--b-pitch-500)" }}>
              {mayEdit
                ? "Added apps show in everyone's sidebar and open in a new window. Their data doesn't sync."
                : "Ask an admin to add an app to everyone's sidebar."}
            </p>
          </div>
          {mayEdit && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="b-btn b-btn-bolster"
            >
              <FaIcon name="plus" className="w-3.5 h-3.5" />
              Add a website
            </button>
          )}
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
            <Section title="Added by your team" show={customShown.length > 0}>
              {customShown.map((l) => (
                <LinkCard
                  key={l.id}
                  name={l.title}
                  detail={(l.url ?? "").replace(/^https?:\/\/|\/$/g, "")}
                  url={l.url ?? ""}
                  added
                  mayEdit={mayEdit}
                  onRemove={() => remove(l.id)}
                />
              ))}
            </Section>

            <Section title="Works with HQ" show={nativeShown.length > 0}>
              {nativeShown.map((c) => {
                const connected = connections.some(
                  (k) => k.connectorId === c.id,
                );
                return (
                  <Card
                    key={c.id}
                    logo={<AppLogo appId={c.id} name={c.name} />}
                    name={c.name}
                    detail={c.description}
                  >
                    {connected && <Badge>Connected</Badge>}
                    <button
                      type="button"
                      onClick={() =>
                        connected
                          ? openSettings("integrations")
                          : setConnecting(c)
                      }
                      className="b-btn b-btn-secondary"
                    >
                      {connected ? "Manage" : "Connect"}
                    </button>
                  </Card>
                );
              })}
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
              title={wanted ? "Apps" : tab}
              note={`${appsShown.length} ${appsShown.length === 1 ? "app" : "apps"}`}
              show={appsShown.length > 0}
            >
              {appsShown.map((a) => {
                const item = links.find((l) => l.appId === a.id);
                return (
                  <LinkCard
                    key={a.id}
                    appId={a.id}
                    name={a.name}
                    detail={a.tagline}
                    url={a.url}
                    added={Boolean(item)}
                    mayEdit={mayEdit}
                    onAdd={() =>
                      add({ title: a.name, url: a.url, appId: a.id })
                    }
                    onRemove={() => item && remove(item.id)}
                  />
                );
              })}
            </Section>

            {nothing && (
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
              </div>
            )}
          </div>
        </div>
      </div>
      {adding && (
        <AddLinkDialog
          start={query.trim()}
          onAdd={add}
          onClose={() => setAdding(false)}
        />
      )}
      {connecting && (
        <ConnectDialog
          connector={connecting}
          onClose={() => setConnecting(null)}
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
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="b-h text-base">{title}</h2>
        {note && (
          <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {note}
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">
        {children}
      </div>
    </section>
  );
}

function Card({
  logo,
  name,
  detail,
  children,
}: {
  logo: ReactNode;
  name: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <article className="b-card h-[76px] px-4 flex items-center gap-3">
      {logo}
      <div className="flex-1 min-w-0">
        <h3
          className="text-sm font-medium truncate"
          style={{ color: "var(--b-pitch)" }}
        >
          {name}
        </h3>
        <p
          className="text-xs truncate"
          title={detail}
          style={{ color: "var(--b-pitch-500)" }}
        >
          {detail}
        </p>
      </div>
      <div className="shrink-0 flex items-center gap-1.5">{children}</div>
    </article>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return (
    <span
      className="text-xs px-1.5 py-0.5 rounded-full"
      style={{ background: "var(--b-cement-200)", color: "var(--b-pitch-600)" }}
    >
      {children}
    </span>
  );
}

function LinkCard({
  appId,
  name,
  detail,
  url,
  added,
  mayEdit,
  onAdd,
  onRemove,
}: {
  appId?: string;
  name: string;
  detail: string;
  url: string;
  added: boolean;
  mayEdit: boolean;
  onAdd?: () => void;
  onRemove: () => void;
}) {
  return (
    <Card
      logo={<AppLogo appId={appId} name={name} />}
      name={name}
      detail={detail}
    >
      {added || !mayEdit ? (
        <button
          type="button"
          aria-label={`Open ${name}`}
          onClick={() => void openExternalUrl(url)}
          className="b-btn b-btn-secondary"
        >
          Open
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Add ${name}`}
          onClick={onAdd}
          className="b-btn b-btn-secondary"
        >
          Add
        </button>
      )}
      {added && mayEdit && (
        <button
          type="button"
          onClick={onRemove}
          title="Remove from sidebar"
          aria-label={`Remove ${name} from sidebar`}
          className="p-1.5 rounded-(--b-radius) b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="x" className="w-3.5 h-3.5" />
        </button>
      )}
    </Card>
  );
}

function ModCard({ mod, onOpen }: { mod: HqMod; onOpen: () => void }) {
  const name = mod.live?.manifest.name ?? "Mod";
  return (
    <Card
      logo={<AppLogo name={name} />}
      name={name}
      detail={mod.live?.manifest.description ?? ""}
    >
      <Badge>{mod.enabled ? "Mod · on" : "Mod · off"}</Badge>
      <button type="button" onClick={onOpen} className="b-btn b-btn-secondary">
        Manage
      </button>
    </Card>
  );
}
