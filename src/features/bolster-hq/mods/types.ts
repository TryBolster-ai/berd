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
  inject: {
    anchor: ModAnchorName;
    position: ModPosition;
    component: string;
  }[];
  pages: ModPageSpec[];
  linkHosts: string[];
  code: string;
  css: string;
  appCss: string;
  /** The part that runs on HQ's server. */
  server?: {
    functions: string[];
    hosts: string[];
    keys: { name: string; label: string; host: string; header: string }[];
    schedules: { name: string; cron: string; fn: string }[];
    webhook: string | null;
  };
}

export const MOD_ANCHORS = [
  "topbar.actions",
  "sidebar.top",
  "sidebar.channels",
  "sidebar.files",
  "sidebar.directMessages",
  "sidebar.bottom",
  "page.top",
  "channel.header",
  "channel.messages",
  "channel.composer",
  "file.page",
] as const;
export type ModAnchorName = (typeof MOD_ANCHORS)[number];

export const MOD_POSITIONS = [
  "before",
  "after",
  "prepend",
  "append",
  "replace",
] as const;
export type ModPosition = (typeof MOD_POSITIONS)[number];

/** What a spot is called on screen, for the ones a mod can take over. */
const SPOT_NAMES: Record<string, string> = {
  canvas: "HQ Canvas",
  myday: "My Day",
  "sidebar.channels": "Channels in the sidebar",
  "sidebar.files": "Files in the sidebar",
  "sidebar.directMessages": "Direct messages in the sidebar",
  "channel.header": "the channel header",
  "channel.messages": "the messages of a channel",
  "channel.composer": "the message box",
  "file.page": "file pages",
};
export const spotName = (spot: string) => SPOT_NAMES[spot] ?? spot;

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
  /** Other mods that take over the same spots. Only the newest shows there. */
  clashes: { spot: string; mod: string }[];
  /** Why its server code stopped by itself. */
  paused: string | null;
}

export interface ModReview {
  findings: { level: "stop" | "note"; text: string }[];
  clashes: HqMod["clashes"];
  replacesNewer: boolean;
}

export interface ModBackendState {
  keys: {
    name: string;
    label: string;
    host: string;
    entered: boolean;
  }[];
  schedules: { name: string; cron: string }[];
  hookUrl: string | null;
  paused: string | null;
  runs: {
    id: string;
    fn: string;
    error: string | null;
    log: string | null;
    startedAt: string;
  }[];
}

/** One mod as it runs for this person: their own draft wins over the live one. */
export interface RunningMod {
  id: string;
  manifest: ModManifest;
  /** Whether the person looking wrote it. Decides what it may read. */
  isAuthor: boolean;
  /** Drafts have data and keys of their own on the server. */
  isDraft: boolean;
}

/** Which of several mods that want the same spot gets it: the person's own draft,
    so they see what they are making, else the newest. */
export const winner = <T extends { mod: RunningMod }>(wanting: T[]) =>
  wanting.findLast(({ mod }) => mod.isDraft) ?? wanting.at(-1);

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
