import { newId } from "../lib/ids";
import { lastPlace } from "../lib/sidebarLayout";
import type { SidebarItem } from "../types";

/** A website or app for everyone's sidebar, at the end of it. */
export const newLink = (
  app: { title: string; url: string; appId?: string },
  items: SidebarItem[],
): SidebarItem => ({
  ...app,
  id: newId("link"),
  kind: "link",
  position: lastPlace(items),
  hidden: false,
});
