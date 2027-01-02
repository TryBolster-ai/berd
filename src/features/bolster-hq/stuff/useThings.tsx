import { type ReactNode, useMemo } from "react";
import { AppLogo } from "../apps/AppLogo";
import { webAddress } from "../apps/webAddress";
import {
  hostLabelOf,
  isAwayFromSaved,
  openWorkspaceTab,
  useWorkspaceBrowser,
} from "../browser/useWorkspaceBrowser";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { useMyChannels } from "../components/sidebar/SidebarChannels";
import { RunIcon } from "../databases/scripts/RunState";
import { SCRIPT, useScripts } from "../databases/scripts/useScripts";
import { openDatabase, useDatabases } from "../databases/useDatabases";
import { openMarketing, useMarketing } from "../marketing/useMarketing";
import { openSocial, useSocial } from "../social/useSocial";
import { useModPages } from "../mods/ModHost";
import { modItemId } from "../lib/sidebarLayout";
import { YouCount } from "../products/parts";
import { COMMIT_STATE_ICON } from "../products/SidebarProducts";
import {
  isListed,
  openAllProducts,
  openProduct,
  useProducts,
} from "../products/useProducts";
import {
  type LocalChangeSummary,
  needsYouNow,
  useLocalChangesSummary,
} from "../store/localChangesSummary";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidebarItem } from "../types";
import { useWorkflows } from "../workflows/useWorkflows";
import type { Thing } from "./tree";

/** What has a line of its own, without `children`, needs the first part of its id in `KINDS`
    of server/stuff/index.mjs as well. Without that nobody can put it in a folder. */
export interface ShownThing extends Thing {
  /** What it is, for a list of different things. */
  kind: string;
  icon: ReactNode;
  /** A count on the right. */
  end?: ReactNode;
  /** New messages in it. */
  unread?: number;
  /** A website, which opens in a window of its own. */
  href?: string;
  /** Shown on hover when more detail helps, such as a coding session's status. */
  tooltip?: string;
  /** Medium text weight when something waits for this person. */
  medium?: boolean;
  /** Nested lines that live under this thing on this device. */
  children?: readonly ShownThing[];
  /** Without it there is only what is in it. */
  open?: () => void;
}

const icon = (name: FaIconName) => (
  <FaIcon name={name} className="w-4 h-4 shrink-0" />
);

const NOTHING: never[] = [];

/* Its id is from when Products was a heading with everything of that kind in it, so that
   it stays where people put it. "All files" and "Design systems" used to stand here too:
   "All files" was removed because Stuff's folder tree already holds every file directly,
   and "Design systems" moved to Settings. */
const ALL_PRODUCTS = "section:products";

/** After every page and website, whose order is that of the sidebar. */
const AFTER_PAGES = 1e9;

/**
 * Everything of HQ that can be in "Stuff", other than files.
 *
 * Products and Channels are items of the sidebar, and were headings in here too. Now
 * they only say in what order those come while they are loose, and hiding one keeps those
 * from the top. "All products" is a page like any other, for what the heading opened.
 *
 * @param items the company's sidebar, without what stays above Stuff
 */
export function useThings(items: SidebarItem[]): ShownThing[] {
  const channels = useMyChannels();
  const pages = useModPages();
  const home = useProducts((s) => s.home);
  const databases = useDatabases((s) => s.databases);
  const tablesById = useDatabases((s) => s.tablesById);
  const scripts = useScripts((s) => s.scripts);
  const marketingHubs = useMarketing((s) => s.hubs);
  const socialHubs = useSocial((s) => s.hubs);
  const localItems = useLocalChangesSummary((s) => s.items);
  const openProductId = useBolsterHqStore((s) => s.view === "product");
  const place = useProducts((s) => s.place);
  const shownId =
    openProductId && place.page === "product" ? place.productId : null;
  const lists = useWorkflows((s) => s.lists);
  const dashboards = useBolsterHqStore((s) => s.dashboards) ?? NOTHING;
  const tabNav = useWorkspaceBrowser((s) => s.tabNav);

  const section = (id: string) => items.find((i) => i.id === id);
  const orderOf = (id: string) => AFTER_PAGES + (section(id)?.position ?? 0);
  const ofSection = {
    products: orderOf("products"),
    channels: orderOf("channels"),
  };
  const hides = {
    products: section("products")?.hidden ?? false,
    channels: section("channels")?.hidden ?? false,
  };

  const own = useMemo(() => {
    const { openChannel, setActiveDashboardId, openSettings } =
      useBolsterHqStore.getState();
    const byProduct = new Map<string, LocalChangeSummary[]>();
    for (const item of localItems) {
      const group = byProduct.get(item.productId) ?? [];
      group.push(item);
      byProduct.set(item.productId, group);
    }
    return [
      ...(home
        ? home.products.map((p): ShownThing => {
            const changesHere = byProduct.get(p.id) ?? [];
            const localUrgent = changesHere.filter((c) =>
              needsYouNow(c.attention),
            ).length;
            return {
              id: `product:${p.id}`,
              kind: "Product",
              title: p.name,
              // The others are a long list, and one click away in "All products".
              loose:
                isListed(p) || p.id === shownId || changesHere.length > 0
                  ? ofSection.products
                  : undefined,
              onlyInFolders: hides.products,
              icon: icon("box"),
              end: <YouCount count={p.needsYou + localUrgent} />,
              open: () => openProduct(p.id, { codingId: undefined }),
              children: changesHere.map((item): ShownThing => {
                const {
                  icon: iconName,
                  color,
                  spin,
                  label,
                } = COMMIT_STATE_ICON[item.commitState];
                const branchSuffix = item.deployedBranch
                  ? ` · ${item.deployedBranch}`
                  : "";
                return {
                  id: `code:${item.changeId}`,
                  kind: "Change",
                  title: item.title,
                  tooltip: `${item.title} — ${label} · ${item.status}${branchSuffix}`,
                  medium: needsYouNow(item.attention),
                  icon: (
                    <FaIcon
                      name={iconName}
                      spin={spin}
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color }}
                    />
                  ),
                  open: () =>
                    openProduct(item.productId, {
                      tab: "code",
                      codingId: item.changeId,
                    }),
                };
              }),
            };
          })
        : []),
      ...channels.map(
        (c): ShownThing => ({
          id: `channel:${c.id}`,
          kind: "Channel",
          title: c.name,
          loose: ofSection.channels,
          onlyInFolders: hides.channels,
          icon: icon(c.private ? "lock" : "hash"),
          unread: c.unread,
          open: () => openChannel(c.id, "chat"),
        }),
      ),
      ...lists.map(
        (l): ShownThing => ({
          id: `list:${l.id}`,
          kind: "List",
          title: l.name,
          icon: icon("listCheck"),
          open: () => openChannel(l.channelId, `list:${l.id}`),
        }),
      ),
      ...dashboards.map(
        (d): ShownThing => ({
          id: `dashboard:${d.id}`,
          kind: "Dashboard",
          title: d.name,
          icon: icon("timeline"),
          open: () => {
            setActiveDashboardId(d.id);
            openSettings("artifacts");
          },
        }),
      ),
      ...marketingHubs.map(
        (m): ShownThing => ({
          id: `marketing:${m.id}`,
          kind: "Marketing",
          title: m.name,
          loose: ofSection.products + 0.5,
          icon: icon("bolt"),
          end:
            m.visibility === "private" ? (
              <FaIcon name="lock" className="w-3 h-3 shrink-0 opacity-60" />
            ) : undefined,
          open: () => openMarketing(m.id),
        }),
      ),
      ...socialHubs.map(
        (soc): ShownThing => ({
          id: `social:${soc.id}`,
          kind: "Social",
          title: soc.name,
          loose: ofSection.products + 0.75,
          icon: icon("send"),
          end:
            soc.visibility === "private" ? (
              <FaIcon name="lock" className="w-3 h-3 shrink-0 opacity-60" />
            ) : soc.myPendingCount > 0 ? (
              <YouCount count={soc.myPendingCount} />
            ) : undefined,
          open: () => openSocial(soc.id),
        }),
      ),
      ...databases.map((db): ShownThing => {
        const tables = tablesById[db.id] ?? [];
        return {
          id: `database:${db.id}`,
          kind: "Database",
          title: db.name,
          loose: ofSection.products + 1,
          icon: icon("database"),
          end:
            db.visibility === "private" ? (
              <FaIcon name="lock" className="w-3 h-3 shrink-0 opacity-60" />
            ) : undefined,
          open: () => {
            void useDatabases.getState().loadTables(db.id);
            openDatabase(db.id);
          },
          // Someone's own scripts come first. There can be hundreds of tables.
          children: [
            ...scripts
              .filter((s) => s.databaseId === db.id)
              .map(
                (s): ShownThing => ({
                  id: `${SCRIPT}${s.id}`,
                  kind: "Script",
                  title: s.name,
                  icon: icon("code"),
                  end: s.lastRun && s.lastRun.status !== "done" && (
                    <RunIcon state={s.lastRun.status} className="w-3 h-3" />
                  ),
                  open: () => openDatabase(db.id, { scriptId: s.id }),
                }),
              ),
            ...tables.map(
              (t): ShownThing => ({
                id: `dbtable:${db.id}:${t.name}`,
                kind: "Table",
                title: t.name,
                icon: icon("table"),
                open: () => openDatabase(db.id, { table: t.name }),
              }),
            ),
          ],
        };
      }),
    ];
  }, [
    home,
    marketingHubs,
    socialHubs,
    databases,
    tablesById,
    scripts,
    localItems,
    shownId,
    channels,
    lists,
    dashboards,
    ofSection.products,
    ofSection.channels,
    hides.products,
    hides.channels,
  ]);

  const fromSidebar = items.flatMap((item): ShownThing[] => {
    const at = {
      title: item.title,
      loose: item.position,
      hidden: item.hidden,
    };
    if (item.kind === "link") {
      const url = webAddress(item.url ?? "");
      if (!url) return [];
      const nav = tabNav[item.id];
      const away = Boolean(nav && isAwayFromSaved(url, nav.url));
      const shownUrl = away && nav ? nav.url : url;
      const shownTitle = away && nav?.title ? `/ ${nav.title}` : item.title;
      return [
        {
          ...at,
          id: `link:${item.id}`,
          kind: "Website",
          title: shownTitle,
          icon: (
            <AppLogo
              appId={away ? undefined : item.appId}
              name={away && nav?.title ? nav.title : item.title}
              url={shownUrl}
              size={18}
            />
          ),
          end: item.private ? (
            <FaIcon name="lock" className="w-3 h-3 shrink-0 opacity-55" />
          ) : undefined,
          tooltip: away
            ? `${nav?.title || hostLabelOf(shownUrl)} — pinned to ${hostLabelOf(url)}`
            : item.private
              ? `${item.title} (Private to you)`
              : undefined,
          href: shownUrl,
          open: () =>
            openWorkspaceTab(
              {
                id: item.id,
                title: away && nav?.title ? nav.title : item.title,
                url: shownUrl,
                appId: item.appId,
                sidebarItemId: item.id,
              },
              "full",
            ),
        },
      ];
    }
    if (item.kind === "mod") {
      const found = pages.find(({ key }) => modItemId(key) === item.id);
      if (!found) return [];
      return [
        {
          ...at,
          id: item.id,
          kind: "Page",
          icon: icon(found.page.icon),
          open: () => useBolsterHqStore.getState().openModPage(found.key),
        },
      ];
    }
    // Without the server there are no products, as without Stuff.
    if (item.id !== "products" || !home) return [];
    return [
      {
        ...at,
        id: ALL_PRODUCTS,
        kind: "Page",
        title: "All products",
        icon: icon("box"),
        // What waits on a product that is not listed, such as unsorted bugs.
        end: <YouCount count={home.unsorted.length} />,
        open: openAllProducts,
      },
    ];
  });
  return [...fromSidebar, ...own];
}

/** What of it is on the screen, the closest first: a list is in a channel too. Files
    know themselves. */
export function useOpenThings(): string[] {
  const place = useProducts((s) => s.place);
  const browserTab = useWorkspaceBrowser((s) => s.activeTab);
  const browserMode = useWorkspaceBrowser((s) => s.viewMode);
  const activeMarketingId = useMarketing((s) => s.activeId);
  const activeSocialId = useSocial((s) => s.activeId);
  const inDatabase = useDatabases((s) =>
    s.activeTab === "script"
      ? `${SCRIPT}${s.activeScriptId}`
      : s.activeTab === "tables" && s.activeTable
        ? `dbtable:${s.activeId}:${s.activeTable}`
        : null,
  );
  const databaseId = useDatabases((s) => s.activeId);
  const open = useBolsterHqStore((s) => {
    switch (s.view) {
      case "channel":
        return `${s.activeChannelTab} channel:${s.activeChannelId}`;
      case "mod":
        return `mod:${s.activeModPage}`;
      case "file":
        return s.activeFileId ? `file:${s.activeFileId}` : "";
      case "settings":
        return s.settingsSection === "artifacts"
          ? `dashboard:${s.activeDashboardId}`
          : "";
      case "product":
        return "product";
      case "marketing":
        return activeMarketingId ? `marketing:${activeMarketingId}` : "";
      case "social":
        return activeSocialId ? `social:${activeSocialId}` : "";
      case "browser":
        return "browser";
      case "database":
        return "database";
      default:
        return "";
    }
  });
  const splitLink =
    browserMode === "split" && browserTab?.sidebarItemId
      ? [`link:${browserTab.sidebarItemId}`]
      : [];
  if (open === "browser") {
    return browserTab?.sidebarItemId
      ? [`link:${browserTab.sidebarItemId}`]
      : [];
  }
  if (open === "database")
    return [
      ...(inDatabase ? [inDatabase] : []),
      `database:${databaseId}`,
      ...splitLink,
    ];
  if (open !== "product") {
    return [...open.split(" ").filter(Boolean), ...splitLink];
  }
  if (place.page === "all") return [ALL_PRODUCTS, ...splitLink];
  if (place.page !== "product") return splitLink;
  const product = `product:${place.productId}`;
  return place.tab === "code" && place.codingId
    ? [`code:${place.codingId}`, product, ...splitLink]
    : [product, ...splitLink];
}
