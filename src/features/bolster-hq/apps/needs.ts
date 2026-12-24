import type { AppConnection, OutsideApp } from "./types";
import { useApps } from "./useApps";

/** One thing that a page cannot do without. */
export interface Need {
  /** Any one of these will do. */
  apps: string[];
  /** What to call it when there are several. */
  name?: string;
  /** What it is for, in this place. */
  why: string;
}

const AI_ACCOUNTS = ["anthropic", "openai", "google"];
const ai = (why: string): Need => ({
  apps: AI_ACCOUNTS,
  name: "an AI account",
  why,
});

/**
 * Which kind of page needs which apps. The page shows what is missing at its top, with
 * the button that connects it, and the window of an app lists the pages that need it.
 *
 * Only what a page cannot work without is a need. What makes it better, such as GitHub
 * for a workflow that posts messages, is not, or every page would begin with a list.
 */
export const PAGES = {
  product: {
    name: "Products",
    needs: [
      {
        apps: ["github"],
        why: "Product managers read the code there and open pull requests.",
      },
      ai("Product managers think, plan and draw with it."),
    ],
  },
  usage: {
    name: "Product health",
    needs: [
      {
        apps: ["bolster"],
        why: "It sends how much each product is used, and what customers report.",
      },
    ],
  },
  bugTracker: {
    name: "Bug trackers",
    needs: [{ apps: ["github"], why: "Each bug becomes an issue there." }],
  },
  agents: { name: "Agents", needs: [ai("Agents answer with it.")] },
  customize: {
    name: "Customize",
    needs: [ai("Customize writes your changes to HQ with it.")],
  },
} satisfies Record<string, { name: string; needs: Need[] }>;

export type PageKind = keyof typeof PAGES;

/** Whether an app does its work. One that waits for its first use counts, because there is
    nothing left to do here. */
const works = (connections: AppConnection[]) =>
  connections.some((c) => c.status !== "broken");
const isMet = (need: Need, apps: OutsideApp[]) =>
  apps.some((a) => need.apps.includes(a.id) && works(a.connections));

/** The needs that nothing meets yet. */
export function useMissing(needs: Need[]): Need[] {
  const { loaded, apps } = useApps();
  if (!loaded) return [];
  return needs.filter((need) => !isMet(need, apps));
}
export const usePageMissing = (page: PageKind) => useMissing(PAGES[page].needs);

/** The pages that cannot work without an app, and what they use it for. */
export const neededBy = (appId: string) =>
  Object.values(PAGES).flatMap(({ name, needs }) =>
    (needs as Need[])
      .filter((need) => need.apps.includes(appId))
      .map(({ why }) => ({ page: name, why })),
  );

/** The pages that stop working when one connection goes. None while another account does
    the same. */
export function pagesLost(
  apps: OutsideApp[],
  appId: string,
  connectionId: string,
) {
  const left = apps.map((a) => ({
    ...a,
    connections: a.connections.filter(
      (c) => a.id !== appId || c.id !== connectionId,
    ),
  }));
  return Object.values(PAGES)
    .filter(({ needs }) =>
      (needs as Need[]).some((n) => n.apps.includes(appId) && !isMet(n, left)),
    )
    .map(({ name }) => name);
}
