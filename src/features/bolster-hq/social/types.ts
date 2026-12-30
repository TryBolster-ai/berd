export type SocialPlatformId =
  | "linkedin"
  | "x"
  | "instagram"
  | "tiktok"
  | "youtube"
  | "threads";

export type FormatLifecycle = "new" | "rising" | "peak" | "stale" | "retired";

export type SocialTabId =
  | "my-socials"
  | "research"
  | "calendar"
  | "routines"
  | "roster";

export interface SocialPlatformMeta {
  id: SocialPlatformId;
  code: string;
  name: string;
  url: string;
  composeUrl: string;
  bg: string;
  fg: string;
}

export const SOCIAL_PLATFORMS: readonly SocialPlatformMeta[] = [
  {
    id: "linkedin",
    code: "LI",
    name: "LinkedIn",
    url: "https://www.linkedin.com/feed/",
    composeUrl: "https://www.linkedin.com/feed/?shareActive=true",
    bg: "#0a66c2",
    fg: "#ffffff",
  },
  {
    id: "x",
    code: "X",
    name: "X",
    url: "https://x.com/home",
    composeUrl: "https://x.com/compose/post",
    bg: "#18181b",
    fg: "#ffffff",
  },
  {
    id: "instagram",
    code: "IG",
    name: "Instagram",
    url: "https://www.instagram.com/",
    composeUrl: "https://www.instagram.com/",
    bg: "#c13584",
    fg: "#ffffff",
  },
  {
    id: "tiktok",
    code: "TT",
    name: "TikTok",
    url: "https://www.tiktok.com/upload",
    composeUrl: "https://www.tiktok.com/upload",
    bg: "#111111",
    fg: "#ffffff",
  },
  {
    id: "youtube",
    code: "YT",
    name: "YouTube",
    url: "https://studio.youtube.com/",
    composeUrl: "https://studio.youtube.com/",
    bg: "#cc181e",
    fg: "#ffffff",
  },
  {
    id: "threads",
    code: "TH",
    name: "Threads",
    url: "https://www.threads.net/",
    composeUrl: "https://www.threads.net/",
    bg: "#262626",
    fg: "#ffffff",
  },
] as const;

export const PLATFORM_BY_ID: Record<SocialPlatformId, SocialPlatformMeta> =
  Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p.id, p])) as Record<
    SocialPlatformId,
    SocialPlatformMeta
  >;

export interface SocialFormat {
  id: string;
  name: string;
  lifecycle: FormatLifecycle;
  platforms: SocialPlatformId[];
  savesLift: string;
  assetDefault: "auto" | "shoot";
  structureDefault: "single" | "thread" | "carousel";
  spec: string;
  updatedAt: string;
}

export interface SocialHook {
  id: string;
  pattern: string;
  tag: string;
  lift: string;
  platforms: SocialPlatformId[];
}

export interface SocialTopic {
  id: string;
  title: string;
  heat: string;
  productTie: string;
  angle: string;
  source: string;
}

export interface WatchlistItem {
  id: string;
  handle: string;
  platform: SocialPlatformId;
  baseline: string;
  outlierViews: string;
  mult: string;
  extractedFormat: string;
  extractedHook: string;
  extracted: boolean;
}

export interface SocialSlide {
  title: string;
  body: string;
}

export interface SocialAsset {
  mode: "auto" | "shoot";
  kind?: string;
  cue?: string;
  shotLength?: string;
  uploaded?: boolean;
  fileName?: string;
  leftTitle?: string;
  leftStat?: string;
  rightTitle?: string;
  rightStat?: string;
}

export interface SocialPost {
  id: string;
  taskKind: "post" | "reply";
  personId: string;
  personName: string;
  platform: SocialPlatformId;
  campaign: string;
  whenLabel: string;
  day: string;
  time: string;
  status: "draft" | "assigned" | "posted" | "skipped";
  source: string;
  structure: "single" | "thread" | "carousel";
  formatId?: string | null;
  topicId?: string | null;
  hookId?: string | null;
  firstComment?: string;
  slides?: SocialSlide[];
  thread?: string[];
  asset?: SocialAsset | null;
  targetAuthor?: string;
  targetContext?: string;
  targetUrl?: string;
  text: string;
  escalationId?: string | null;
  similarityWarning?: string | null;
  metrics?: { saves: number; replies: number; leads: number };
  postedAt?: string;
  postedUrl?: string | null;
  updatedAt: string;
  /** Present when flattened into `/me` queue across hubs. */
  hubId?: string;
  hubName?: string;
}

export interface SocialRoutine {
  id: string;
  agent: string;
  name: string;
  cadence: string;
  enabled: boolean;
  status: string;
  lastRunAt: string;
}

export interface SocialBrandAccount {
  platform: SocialPlatformId;
  handle: string;
  connected: boolean;
  vaultScoped: boolean;
}

export interface SocialPrivateAccount {
  platform: SocialPlatformId;
  handle: string;
  connected: boolean;
}

export interface SocialPrivateProfile {
  userId: string;
  accounts: SocialPrivateAccount[];
  voiceSummary: string;
  voiceRules: string[];
  weeklyCap: number;
  updatedAt: string;
}

export interface SocialRosterEntry {
  id: string;
  kind: "brand" | "person";
  name: string;
  role: string;
  initials: string;
  connectedPlatforms: SocialPlatformId[];
  voiceSummary: string;
  voiceRuleCount: number;
  weeklyCap: number;
  weeklyUsed: number;
  saves: number;
  leads: number;
}

export interface SocialHub {
  id: string;
  name: string;
  domain: string;
  brandHandle: string;
  status: string;
  formats: SocialFormat[];
  hooks: SocialHook[];
  topics: SocialTopic[];
  watchlist: WatchlistItem[];
  posts: SocialPost[];
  routines: SocialRoutine[];
  brandAccounts: SocialBrandAccount[];
  ownerId: string;
  visibility: "company" | "private";
  createdAt: string;
  updatedAt: string;
}

export interface SocialHubSummary {
  id: string;
  name: string;
  domain: string;
  brandHandle: string;
  status: string;
  visibility: "company" | "private";
  ownerId: string;
  myPendingCount: number;
  totalPendingCount: number;
  postedCount: number;
  risingFormats: number;
  updatedAt: string;
}
