import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { HqPermission } from "../types";

/* The server decides. This only hides what it would refuse. */

export const PERMISSION_LABELS: Record<
  HqPermission,
  { name: string; help: string }
> = {
  admin: { name: "Admin", help: "Everything, and deciding who may do what" },
  sidebar: { name: "Sidebar", help: "Change the sidebar everyone sees" },
  "mods.build": {
    name: "Build mods",
    help: "Build mods and try them on their own screen",
  },
  "mods.install": {
    name: "Publish mods",
    help: "Publish mods, and turn them on or off, for everyone",
  },
};

/** Whether the person looking may do something for the whole company. Without
    sign-in, HQ runs on one person's own computer and nothing is held back. */
export function useMay(permission: HqPermission): boolean {
  return useBolsterHqStore((s) => {
    if (!s.serverAuthenticated) return true;
    const has = s.people.find((p) => p.id === s.currentUserId)?.permissions;
    return Boolean(has?.includes("admin") || has?.includes(permission));
  });
}
