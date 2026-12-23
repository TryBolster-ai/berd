import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Filter, Sort, View } from "../model";

/* What each person has to themselves in a database: the view they are in, groups they
   closed, and filters and sorts they try out. Those are for everyone only after "Save
   for everyone". Everything else in a view is shared from the start. */

export interface Draft {
  /** Left out when they did not change it. */
  filter?: Filter | null;
  sorts?: Sort[];
}

interface Mine {
  /** The open view, by place: a database or a block in a page. */
  views: Record<string, string>;
  drafts: Record<string, Draft>;
  closed: Record<string, string[]>;
}

export const useMine = create<Mine>()(
  persist(() => ({ views: {}, drafts: {}, closed: {} }) as Mine, {
    name: "bolster-hq:databases",
  }),
);

/* A view is only unique within its database: every new one has a view "first". */
export const viewKey = (databaseId: string, viewId: string) =>
  `${databaseId}/${viewId}`;

export const mineActions = {
  open: (place: string, viewId: string) =>
    useMine.setState((s) => ({ views: { ...s.views, [place]: viewId } })),

  draft: (key: string, change: Draft) =>
    useMine.setState((s) => ({
      drafts: { ...s.drafts, [key]: { ...s.drafts[key], ...change } },
    })),

  dropDraft: (key: string) =>
    useMine.setState((s) => {
      const { [key]: _gone, ...drafts } = s.drafts;
      return { drafts };
    }),

  toggleGroup: (key: string, group: string) =>
    useMine.setState((s) => {
      const now = s.closed[key] ?? [];
      const next = now.includes(group)
        ? now.filter((g) => g !== group)
        : [...now, group];
      return { closed: { ...s.closed, [key]: next } };
    }),
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** A view with what this person tries out in it, and whether that differs. */
export function withDraft(view: View, draft: Draft | undefined) {
  const mine: View = {
    ...view,
    ...(draft?.filter !== undefined && { filter: draft.filter }),
    ...(draft?.sorts && { sorts: draft.sorts }),
  };
  const differs =
    !same(mine.filter, view.filter) || !same(mine.sorts, view.sorts);
  return { view: mine, differs };
}
