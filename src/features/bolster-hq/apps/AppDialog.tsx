import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { HqDialog } from "../components/HqDialog";
import { useSidebarItems } from "../components/sidebar/WorkspaceSidebar";
import { useMay } from "../lib/permissions";
import { openExternalUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SettingsSectionId } from "../types";
import { AppLogo } from "./AppLogo";
import { ConnectForm } from "./ConnectForm";
import { ConnectionCard } from "./ConnectionCard";
import { type MarketApp, useMarket } from "./market";
import { neededBy } from "./needs";
import { newLink } from "./newLink";
import { closeApp, type Connected, openApp, useApps } from "./useApps";

/** The window of the app that was opened, over whatever page asked for it, so that nobody
    loses their place to connect something. */
export function AppWindow() {
  const opened = useApps((s) => s.opened);
  const market = useMarket();
  if (!opened) return null;
  const found = opened.flatMap((id) => market.find((a) => a.id === id) ?? []);
  if (found.length === 1)
    return <AppDialog key={found[0].id} app={found[0]} onClose={closeApp} />;
  return found.length > 1 ? <Chooser apps={found} onClose={closeApp} /> : null;
}

/** For a need that any of several apps can meet. */
function Chooser({
  apps,
  onClose,
}: {
  apps: MarketApp[];
  onClose: () => void;
}) {
  return (
    <HqDialog title="Which one do you have?" onClose={onClose}>
      <ul className="space-y-2">
        {apps.map((app) => (
          <li key={app.id}>
            <button
              type="button"
              onClick={() => openApp(app.id)}
              className="w-full flex items-center gap-3 p-3 rounded-(--b-radius) text-left b-hover-btn"
              style={{ border: "1px solid var(--b-line-card)" }}
            >
              <AppLogo appId={app.logo} name={app.name} />
              <span className="min-w-0">
                <span
                  className="block text-sm font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {app.name}
                </span>
                <Small>{app.detail}</Small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </HqDialog>
  );
}

/**
 * Everything about one app, the same for each: what HQ does with it, which pages need it,
 * its connections, and its place in the sidebar. Everybody can look, and an admin
 * changes it.
 */
function AppDialog({ app, onClose }: { app: MarketApp; onClose: () => void }) {
  const { outside } = app;
  const mayConnect = useMay("admin");
  const formId = useId();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Connected | null>(null);
  const connections = outside?.connections ?? [];
  const form = mayConnect ? outside?.form : null;
  const connecting = Boolean(form && (adding || !connections.length));

  return (
    <HqDialog
      title={app.name}
      onClose={onClose}
      footer={
        connecting ? (
          <>
            <button
              type="button"
              onClick={adding ? () => setAdding(false) : onClose}
              className="b-btn b-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={busy}
              className="b-btn b-btn-bolster"
            >
              {busy ? "Connecting…" : "Connect"}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Done
          </button>
        )
      }
    >
      <div className="space-y-5 text-sm">
        <div className="flex items-center gap-3">
          <AppLogo appId={app.logo} name={app.name} size={48} />
          <p className="flex-1 min-w-0 break-words">{app.detail}</p>
        </div>
        {outside && <NeededBy appId={outside.id} />}
        {outside && connections.length > 0 && !adding && (
          <Part title={connections.length > 1 ? "Connections" : "Connection"}>
            <ul className="space-y-2">
              {connections.map((c) => (
                <ConnectionCard
                  key={c.id}
                  app={outside}
                  connection={c}
                  made={made?.id === c.id ? made : null}
                  mayChange={mayConnect && Boolean(outside.form)}
                />
              ))}
            </ul>
            {form && outside.many && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="b-btn b-btn-ghost -ml-3"
              >
                Connect another
              </button>
            )}
          </Part>
        )}
        {outside && form && connecting && (
          <Part title={`Connect ${app.name}`}>
            <ConnectForm
              id={formId}
              app={outside}
              form={form}
              onBusy={setBusy}
              onConnected={(next) => {
                setMade(next);
                setAdding(false);
                toast.success(`${app.name} is connected`);
              }}
            />
          </Part>
        )}
        {outside && !mayConnect && !connections.length && (
          <p>Ask an admin to connect it.</p>
        )}
        {outside && <InSettings app={app} onLeave={onClose} />}
        {app.site && !connecting && <Website app={app} site={app.site} />}
      </div>
    </HqDialog>
  );
}

const Small = ({ children }: { children: ReactNode }) => (
  <span className="block text-xs" style={{ color: "var(--b-pitch-600)" }}>
    {children}
  </span>
);

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2.5">
    <h3 className="b-h text-sm">{title}</h3>
    {children}
  </section>
);

function NeededBy({ appId }: { appId: string }) {
  const pages = neededBy(appId);
  if (!pages.length) return null;
  return (
    <Part title="Needed for">
      <ul className="space-y-1.5">
        {pages.map(({ page, why }) => (
          <li key={page}>
            <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
              {page}
            </span>
            <Small>{why}</Small>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** What is decided on a page of its own: which model of an AI account HQ uses, and the
    connections that take more than a form. */
function InSettings({
  app: { outside, category },
  onLeave,
}: {
  app: MarketApp;
  onLeave: () => void;
}) {
  const isAdmin = useMay("admin");
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const connected = Boolean(outside?.connections.length);
  const [section, label]: [SettingsSectionId | null, string] =
    outside?.settings && isAdmin
      ? [outside.settings, connected ? "Open its settings" : "Set it up"]
      : category === "AI" && connected
        ? ["subscriptions", "Choose its model"]
        : [null, ""];
  if (!section) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onLeave();
        openSettings(section);
      }}
      className="b-btn b-btn-secondary"
    >
      {label}
    </button>
  );
}

/** Its website, which anyone can open and an admin can put in everyone's sidebar. That
    syncs nothing: a connection does. */
function Website({
  app,
  site,
}: {
  app: MarketApp;
  site: NonNullable<MarketApp["site"]>;
}) {
  const mayEdit = useMay("sidebar");
  const add = useAddToSidebar();
  const remove = useBolsterHqStore((s) => s.removeSidebarItem);
  const { item } = app;
  return (
    <Part title={app.outside ? `${site.name}'s website` : "Website"}>
      <Small>
        {item
          ? "It is in everyone's sidebar and opens in a new window."
          : "In the sidebar it is one click away for everyone. Its data doesn't sync."}
      </Small>
      <div className="flex flex-wrap gap-2">
        {mayEdit && !item && (
          <button
            type="button"
            onClick={() => add(site)}
            className="b-btn b-btn-secondary"
          >
            Add to sidebar
          </button>
        )}
        <button
          type="button"
          onClick={() => void openExternalUrl(site.url)}
          className="b-btn b-btn-secondary"
        >
          Open
        </button>
        {mayEdit && item && (
          <button
            type="button"
            onClick={() => {
              remove(item.id);
              // One that somebody added is nowhere else.
              if (!site.catalogId) closeApp();
            }}
            className="b-btn b-btn-ghost"
          >
            Remove from sidebar
          </button>
        )}
      </div>
    </Part>
  );
}

/** Puts a website in the sidebar of the whole company. */
export function useAddToSidebar() {
  const items = useSidebarItems();
  const change = useBolsterHqStore((s) => s.changeSidebar);
  return ({
    name,
    url,
    catalogId,
  }: {
    name: string;
    url: string;
    catalogId?: string;
  }) => {
    const link = newLink(
      { title: name, url, ...(catalogId && { appId: catalogId }) },
      items,
    );
    change([{ item: link, patch: {} }]);
    toast.success(`${name} is in everyone's sidebar`);
  };
}
