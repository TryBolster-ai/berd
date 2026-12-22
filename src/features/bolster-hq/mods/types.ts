import type { FaIconName } from "../components/FaIcon";
import type { HqViewId } from "../types";

export interface ModPageSpec {
  id: string;
  title: string;
  icon: FaIconName;
  component: string;
  replaces?: Extract<HqViewId, "canvas" | "myday">;
}

/** A mod, as server/mods/manifest.mjs checks it. */
export interface ModManifest {
  name: string;
  description: string;
  permissions: string[];
  inject: { anchor: ModAnchorName; component: string }[];
  pages: ModPageSpec[];
  linkHosts: string[];
  code: string;
  css: string;
  appCss: string;
}

export const MOD_ANCHORS = [
  "topbar.actions",
  "sidebar.top",
  "sidebar.bottom",
  "page.top",
  "channel.header",
  "channel.composer",
] as const;
export type ModAnchorName = (typeof MOD_ANCHORS)[number];

export interface ModChatEntry {
  role: "user" | "agent";
  text: string;
  failed?: boolean;
}

export interface HqMod {
  id: string;
  enabled: boolean;
  live: { manifest: ModManifest; author: string } | null;
  canUndo: boolean;
  draft: ModManifest | null;
  chat: ModChatEntry[];
  writing: boolean;
}

/** One mod as it runs for this person: their own draft wins over the live one. */
export interface RunningMod {
  id: string;
  manifest: ModManifest;
  /** Whether the person looking wrote it. Decides what it may read. */
  isAuthor: boolean;
}

/** What a mod draws: text, or an element described as data. */
export type ModNode =
  | string
  | {
      type: string;
      props: Record<string, unknown>;
      on: Record<string, number>;
      children: ModNode[];
    };

export type ModProps = Record<string, string | undefined>;
