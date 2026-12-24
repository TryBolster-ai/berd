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

/**
 * Everything of HQ that can be in "Stuff", other than files.
 *
 * @param items the company's sidebar, without what stays above Stuff. What someone hid
 *   there does not show here either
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

  const own = useMemo(() => {
    const { openChannel, setActiveDashboardId, openSettings } =
      useBolsterHqStore.getState();
    const sections = {
      products: { icon: icon("box"), open: openAllProducts },
      channels: { icon: icon("hash"), open: undefined },
      files: { icon: icon("layers"), open: () => driveActions.show("all") },
    };
    return {
      sections,
      things: [
        ...(home
          ? [
              ...home.products.map(
                (p): ShownThing => ({
                  id: `product:${p.id}`,
                  kind: "Product",
                  title: p.name,
                  // The others are a long list, and one click away under Products.
                  home:
                    p.stage !== "off" || p.id === shownId
                      ? "section:products"
                      : undefined,
                  icon: icon("box"),
                  end: <YouCount count={p.needsYou} />,
                  open: () => openProduct(p.id),
                }),
              ),
              {
                id: "page:systems",
                kind: "Page",
                title: "Design systems",
                home: "section:products",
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
            home: "section:channels",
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
      ],
    };
  }, [home, shownId, channels, lists, dashboards]);

  const fromSidebar = items.flatMap((item): ShownThing[] => {
    const at = {
      title: item.title,
      home: null,
      hidden: item.hidden,
      position: item.position,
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
    const section = own.sections[item.id as keyof typeof own.sections];
    // Without the server there are no products, as without Stuff.
    if (!section || (item.id === "products" && !home)) return [];
    return [
      {
        ...at,
        ...section,
        id: `section:${item.id}`,
        kind: "Section",
        end:
          // What waits on a product that is not listed, such as unsorted bugs.
          item.id === "products" ? (
            <YouCount count={home?.unsorted.length ?? 0} />
          ) : undefined,
      },
    ];
  });
  return [...fromSidebar, ...own.things];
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
        return s.activeFileId ? `file:${s.activeFileId}` : "section:files";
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
  if (place.page === "all") return ["section:products"];
  return [
    place.page === "product" ? `product:${place.productId}` : "page:systems",
  ];
}
