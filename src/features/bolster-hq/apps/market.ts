import type { Tone } from "../components/Pill";
import type { FaIconName } from "../components/FaIcon";
import { useSidebarItems } from "../components/sidebar/WorkspaceSidebar";
import type { SidebarItem } from "../types";
import { type AppCategory, CATALOG } from "./catalog";
import type { AppConnection, OutsideApp } from "./types";
import { useApps } from "./useApps";

/** One app of the marketplace, whatever HQ can do with it. */
export interface MarketApp {
  id: string;
  name: string;
  detail: string;
  /** null for a website that somebody here added. */
  category: AppCategory | null;
  logo?: string;
  /** Other words people may look for it with. */
  also: string;
  /** Its website, for the sidebar. `catalogId` is what the sidebar knows it by. */
  site: { url: string; name: string; catalogId?: string } | null;
  /** Where it is in the sidebar. */
  item: SidebarItem | null;
  /** How HQ is connected to it, when HQ can be. */
  outside: OutsideApp | null;
}

/** The same company under another name in the catalog. */
const CATALOG_IDS: Record<string, string> = {
  anthropic: "claude-console",
  openai: "openai-platform",
  google: "google-gemini",
  "meta-ads": "meta-business",
};
/** Which logo an app goes by. The same on its card and where a page asks for it. */
export const logoOf = (appId: string) => CATALOG_IDS[appId] ?? appId;

/** Where the ones go that have no website of their own. */
const PLACES: Record<string, AppCategory> = {
  http: "Automation",
  bolster: "Construction & field",
  "google-sign-in": "Security & access",
  s3: "Files & docs",
};

/** Websites for built-in HQ integrations that are not separate entries in `CATALOG`. */
const BUILTIN_SITES: Record<
  string,
  { url: string; name: string; catalogId: string }
> = {
  bolster: {
    url: "https://app.bolsterbuilt.com",
    name: "Bolster",
    catalogId: "bolster",
  },
};

/**
 * Everything in the marketplace, each app once. GitHub used to be in it twice: as a tool
 * to connect, and as a website for the sidebar. Now both are in one window.
 */
export function marketApps(
  outside: OutsideApp[],
  items: SidebarItem[],
): MarketApp[] {
  const links = items.filter((i) => i.kind === "link");
  const linkTo = (catalogId: string) =>
    links.find((l) => l.appId === catalogId) ?? null;

  const connectable = outside.map((app): MarketApp => {
    const listed = CATALOG.find((a) => a.id === logoOf(app.id));
    const fallbackSite = BUILTIN_SITES[app.id] ?? null;
    const site = listed
      ? { url: listed.url, name: listed.name, catalogId: listed.id }
      : fallbackSite;
    return {
      id: app.id,
      name: app.name,
      detail: app.description,
      category: listed?.category ?? PLACES[app.id] ?? "Automation",
      logo: logoOf(app.id),
      also: listed ? `${listed.name} ${listed.tagline}` : "",
      site,
      item: site?.catalogId ? linkTo(site.catalogId) : null,
      outside: app,
    };
  });
  const taken = new Set(connectable.map((a) => a.site?.catalogId));
  const websites = CATALOG.filter((a) => !taken.has(a.id)).map(
    ({ id, name, tagline, category, url }): MarketApp => ({
      id,
      name,
      detail: tagline,
      category,
      logo: id,
      also: "",
      site: { url, name, catalogId: id },
      item: linkTo(id),
      outside: null,
    }),
  );
  const own = links
    .filter((l) => !l.appId)
    .map((l): MarketApp => {
      const url = l.url ?? "";
      return {
        id: l.id,
        name: l.title,
        detail: url.replace(/^https?:\/\/|\/$/g, ""),
        category: null,
        also: "",
        site: { url, name: l.title },
        item: l,
        outside: null,
      };
    });
  return [...own, ...connectable, ...websites];
}

export const useMarket = () =>
  marketApps(
    useApps((s) => s.apps),
    useSidebarItems(),
  );

interface State {
  text: string;
  tone: Tone;
  icon?: FaIconName;
}

const STATES = {
  on: { text: "Connected", tone: "plain", icon: "check" },
  waiting: { text: "Waiting", tone: "plain", icon: "clock" },
  broken: { text: "Needs attention", tone: "warn", icon: "warning" },
} satisfies Record<string, State>;

export const connectionState = ({ status }: AppConnection): State =>
  STATES[status];

/** What a card says about its app in a word, or null when it was never added. The worst
    of several connections, because that one needs somebody. */
export function stateOf({ outside, item }: MarketApp): State | null {
  for (const status of ["broken", "waiting", "on"] as const)
    if (outside?.connections.some((c) => c.status === status))
      return STATES[status];
  return item ? { text: "In the sidebar", tone: "plain" } : null;
}
