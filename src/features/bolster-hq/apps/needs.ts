import type { OutsideApp } from "./types";
import { useApps, useConnections, works } from "./useApps";

/** One thing that a page cannot do without. */
export interface Need {
  /** Any one of these will do. */
  apps: string[];
  /** What to call it when there are several. */
  name?: string;
  /** What it is for, in this place. */
  why: string;
  /** The connections that were chosen here already. Then only these count, because another
      one of the same app that works does not help what names this one. `instead` says how
      to choose another, for when one of them is gone: connecting the app again makes a
      new connection and repairs nothing. */
  uses?: { ids: string[]; instead: string };
}

const AI_ACCOUNTS = ["anthropic", "openai", "google"];
const ai = (why: string): Need => ({
  apps: AI_ACCOUNTS,
  name: "an AI account",
  why,
});

/**
 * Which kind of page needs which apps. A page says what is missing with the button that
 * connects it, and the window of an app lists the pages that need it.
 *
 * Products, coding on them, their health, competitors, routines and Customize say it at
 * their top as soon as it is missing, and so does a list whose workflows use an app. A
 * private chat with an agent says it where a person is about to write to it.
 *
 * A channel and a file say it only after an agent could not answer there. They are for
 * people too and go on without one, so asking above each of them would be in the way of
 * everybody who never asks an agent anything.
 *
 * Marketing says it while no ad account is linked, and its ads can be made without one.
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
  // No AI account: people code with their own, on their own computer.
  coding: {
    name: "Coding on products",
    needs: [
      {
        apps: ["github"],
        why: "HQ opens the pull request there, follows its tests and merges it.",
      },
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
  // Not any AI account: the others answer without looking, so this used to pay one of
  // them for a list of names and then fail. The table can be filled in by hand without it.
  competitors: {
    name: "Competitors",
    needs: [
      {
        apps: ["anthropic"],
        why: "It reads the pages of competitors on the web. Only Anthropic can.",
      },
    ],
  },
  bugTracker: {
    name: "Bug trackers",
    needs: [{ apps: ["github"], why: "Each bug becomes an issue there." }],
  },
  agents: { name: "Agents", needs: [ai("Agents answer with it.")] },
  writing: {
    name: "Writing in Files",
    needs: [ai("Agents write and answer in your files with it.")],
  },
  routines: {
    name: "Routines",
    needs: [ai("Agents do what a routine asks with it.")],
  },
  // Not Stripe: until it is connected, sales are what the ad networks and the website say.
  marketing: {
    name: "Marketing",
    needs: [
      {
        apps: ["meta-ads", "google-ads"],
        name: "an ad network",
        why: "HQ reads there what your ads cost and bring in.",
      },
    ],
  },
  marketingHooks: {
    name: "Hooks in Marketing",
    needs: [ai("It writes hooks for your ads.")],
  },
  customize: {
    name: "Customize",
    needs: [ai("Customize writes your changes to HQ with it.")],
  },
} satisfies Record<string, { name: string; needs: Need[] }>;

export type PageKind = keyof typeof PAGES;

const isMet = (need: Need, apps: OutsideApp[]) => {
  const have = apps
    .filter((a) => need.apps.includes(a.id))
    .flatMap((a) => a.connections);
  return need.uses
    ? need.uses.ids.every((id) => works(have.find((c) => c.id === id)))
    : have.some(works);
};

/** What is wrong with the one connection that something uses, or null while nobody knows
    or nothing is. */
export function useProblem(appId: string, connectionId: string) {
  const loaded = useApps((s) => s.loaded);
  const connection = useConnections(appId).find((c) => c.id === connectionId);
  if (!loaded || works(connection)) return null;
  return connection ? "broken" : "gone";
}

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
