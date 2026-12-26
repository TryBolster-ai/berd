import { newId } from "../lib/ids";
import { lastPlace } from "../lib/sidebarLayout";
import type { SidebarItem } from "../types";

/** A website or app for the sidebar, at the end of it. */
export const newLink = (
  app: {
    title: string;
    url: string;
    appId?: string;
    private?: boolean;
    ownerId?: string;
    authScope?: "company" | "user";
  },
  items: SidebarItem[],
): SidebarItem => ({
  ...app,
  id: newId("link"),
  kind: "link",
  position: lastPlace(items),
  hidden: false,
});
