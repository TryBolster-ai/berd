import { type ReactNode, useMemo } from "react";
import { AppLogo } from "../apps/AppLogo";
import { webAddress } from "../apps/webAddress";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { useMyChannels } from "../components/sidebar/SidebarChannels";
import { driveActions } from "../files/drive/useDrive";
import { useModPages } from "../mods/ModHost";
import { modItemId } from "../lib/sidebarLayout";
import { openExternalUrl } from "../platform/bridge";
import { YouCount } from "../products/parts";
import {
  isListed,
  openAllProducts,
  openProduct,
  openSystems,
  useProducts,
} from "../products/useProducts";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidebarItem } from "../types";
import { useWorkflows } from "../workflows/useWorkflows";
import type { Thing } from "./tree";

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
  /** Without it there is only what is in it. */
  open?: () => void;
}

const icon = (name: FaIconName) => (
  <FaIcon name={name} className="w-4 h-4 shrink-0" />
);

const NOTHING: never[] = [];

/* Their ids are from when they were headings with everything of a kind in them, so that
   they stay where people put those. */
const ALL_PRODUCTS = "section:products";
const ALL_FILES = "section:files";

/** After every page and website, whose order is that of the sidebar. */
const AFTER_PAGES = 1e9;

/**
 * Everything of HQ that can be in "Stuff", other than files.
 *
 * Products, Channels and Files are items of the sidebar, and were headings in here too. Now
 * they only say in what order those come while they are loose, and hiding one keeps those
 * from the top. "All products" and "All files" are pages like any other, for what the
 * headings opened.
 *
 * @param items the company's sidebar, without what stays above Stuff
 */
export function useThings(items: SidebarItem[]): ShownThing[] {
  const channels = useMyChannels();
  const pages = useModPages();
  const home = useProducts((s) => s.home);
  const openProductId = useBolsterHqStore((s) => s.view === "product");
  const place = useProducts((s) => s.place);
  const shownId =
    openProductId && place.page === "product" ? place.productId : null;
  const lists = useWorkflows((s) => s.lists);
  const dashboards = useBolsterHqStore((s) => s.dashboards) ?? NOTHING;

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
    return [
      ...(home
        ? [
            ...home.products.map(
              (p): ShownThing => ({
                id: `product:${p.id}`,
                kind: "Product",
                title: p.name,
                // The others are a long list, and one click away in "All products".
                loose:
                  isListed(p) || p.id === shownId
                    ? ofSection.products
                    : undefined,
                onlyInFolders: hides.products,
                icon: icon("box"),
                end: <YouCount count={p.needsYou} />,
                open: () => openProduct(p.id),
              }),
            ),
            {
              id: "page:systems",
              kind: "Page",
              title: "Design systems",
              loose: ofSection.products,
              onlyInFolders: hides.products,
              icon: icon("brush"),
              open: () => openSystems(),
            } satisfies ShownThing,
          ]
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
    ];
  }, [
    home,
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
      return [
        {
          ...at,
          id: `link:${item.id}`,
          kind: "Website",
          icon: <AppLogo appId={item.appId} name={item.title} size={18} />,
          href: url,
          open: () => void openExternalUrl(url),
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
    if (item.id === "files")
      return [
        {
          ...at,
          id: ALL_FILES,
          kind: "Page",
          title: "All files",
          icon: icon("layers"),
          open: () => driveActions.show("all"),
        },
      ];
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
  const open = useBolsterHqStore((s) => {
    switch (s.view) {
      case "channel":
        return `${s.activeChannelTab} channel:${s.activeChannelId}`;
      case "mod":
        return `mod:${s.activeModPage}`;
      case "file":
        return s.activeFileId ? `file:${s.activeFileId}` : ALL_FILES;
      case "settings":
        return s.settingsSection === "artifacts"
          ? `dashboard:${s.activeDashboardId}`
          : "";
      case "product":
        return "product";
      default:
        return "";
    }
  });
  if (open !== "product") return open.split(" ").filter(Boolean);
  if (place.page === "all") return [ALL_PRODUCTS];
  return [
    place.page === "product" ? `product:${place.productId}` : "page:systems",
  ];
}
