/* What the server says about Marketing. It is described in server/marketing. Amounts are
   called "Usd" from when there was only that: they are in the `currency` of the hub. */

export type AdPlatformId =
  | "meta"
  | "google"
  | "youtube"
  | "tiktok"
  | "x"
  | "bing"
  | "linkedin";

export type CreativeStage =
  | "brief"
  | "script"
  | "produce"
  | "edit"
  | "qa"
  | "live"
  | "winner"
  | "killed";

export type MarketingTabId =
  | "overview"
  | "factory"
  | "channels"
  | "partners"
  | "setup";

/** How many days the numbers are of. */
export const TIMES = [7, 14, 30, 90] as const;
export type Days = (typeof TIMES)[number];

/** Whose count of sales is shown: HQ's own, or what each ad network says of itself. There
    used to be four of these, and three were the first one times a fixed number. */
export type Counting = "hq" | "networks";

export type OptimizerCadence = "manual" | "15m" | "hourly" | "6h";

export interface AdPlatform {
  id: AdPlatformId;
  label: string;
  short: string;
  accent: string;
  /** The app in Apps that HQ reads it with. Without one it can only be planned for. */
  appId?: string;
}

export const AD_PLATFORMS: readonly AdPlatform[] = [
  {
    id: "meta",
    label: "Meta Ads",
    short: "Meta",
    accent: "#0866ff",
    appId: "meta-ads",
  },
  {
    id: "google",
    label: "Google Ads",
    short: "Google",
    accent: "#2563eb",
    appId: "google-ads",
  },
  {
    id: "youtube",
    label: "YouTube Ads",
    short: "YouTube",
    accent: "#dc2626",
    appId: "google-ads",
  },
  { id: "tiktok", label: "TikTok Ads", short: "TikTok", accent: "#e11d48" },
  { id: "x", label: "X Ads", short: "X", accent: "#737373" },
  { id: "bing", label: "Microsoft Ads", short: "Bing", accent: "#008373" },
  {
    id: "linkedin",
    label: "LinkedIn Ads",
    short: "LinkedIn",
    accent: "#0a66c2",
  },
];

export const PLATFORM_BY_ID = Object.fromEntries(
  AD_PLATFORMS.map((p) => [p.id, p]),
) as Record<AdPlatformId, AdPlatform>;

export interface AdAccount {
  id: string;
  /** What the ad network calls it. */
  accountId: string;
  name: string;
  /** The app it was linked with. Samples have none. */
  network?: string;
  connectionId?: string;
  currency?: string;
  timeZone?: string;
  pixelId: string;
  /** Whether HQ tells Meta of payments that came from its ads. */
  sendPurchases?: boolean;
  lastSyncAt: string | null;
  syncError?: string | null;
  sendError?: string | null;
}

/** One that could be linked. */
export type AvailableAccount = Pick<
  AdAccount,
  "accountId" | "name" | "currency"
>;

export interface AdSetAd {
  id: string;
  name: string;
  /** What a planned one is for. */
  ratio?: string;
  utmUrl?: string;
  spendUsd?: number;
  valueUsd?: number;
  views3s?: number;
  impressions?: number;
}

export interface AdSet {
  id: string;
  name: string;
  spendUsd?: number;
  valueUsd?: number;
  ads: AdSetAd[];
}

export interface AdCampaign {
  id: string;
  name: string;
  platform: AdPlatformId;
  objective: string;
  /** "planned" is only in HQ, until somebody creates it in the ad network. */
  status: "planned" | "active" | "paused" | "ended";
  dailyBudgetUsd: number | null;
  /** Another campaign spends from the same budget, so HQ does not change it. */
  sharedBudget?: boolean;
  creativeIds: string[];
  adSets: AdSet[];
  /** A budget that somebody was asked about in "Needs you". */
  pendingChange?: { escalationId: string; dailyBudgetUsd: number } | null;
  changeError?: string | null;
}

export interface CreativeMedia {
  id?: string;
  url: string;
  role?: string;
  filename: string;
  mimeType: string;
  kind: "video" | "image";
  sizeBytes?: number;
}

export interface CreativeComment {
  id: string;
  sec: number;
  author: string;
  text: string;
  resolved: boolean;
  at: string;
}

export interface CreativeHook {
  id: string;
  label: string;
  visual: string;
  line: string;
  overlay: string;
}

export interface CreativeShot {
  id: string;
  timecode: string;
  visual: string;
  notes: string;
  done: boolean;
}

/** Of the last thirty days, from the ad network. All zero until an ad with the code of the
    cut in its name has run. */
export interface CreativeMetrics {
  spendUsd: number;
  revenueUsd: number;
  roas: number;
  cpaUsd: number;
  ctr: number;
  /** How many of a hundred watched for three seconds. */
  hookRate: number;
  /** How many of a hundred of those saw half of it. */
  holdRate: number;
  frequency: number;
  conversions: number;
}

export interface AdCreative {
  id: string;
  code: string;
  title: string;
  stage: CreativeStage;
  format: string;
  productionMode: "ugc" | "ai";
  angle: string;
  owner: string;
  creator: string;
  ratios: string[];
  platforms: AdPlatformId[];
  parentId: string | null;
  iterationNote: string;
  landingUrl: string;
  cta: string;
  hooks: CreativeHook[];
  shots: CreativeShot[];
  metrics: CreativeMetrics;
  media: CreativeMedia | null;
  assets: CreativeMedia[];
  comments: CreativeComment[];
  shareToken: string;
  updatedAt: string;
}

export interface CompetitorSwipe {
  id: string;
  brand: string;
  platform: AdPlatformId;
  format: string;
  daysActive?: number | null;
  hookText: string;
  angle: string;
  url?: string;
  thumbnail?: string | null;
  notes: string;
}

export interface BuyerObjection {
  id: string;
  source: string;
  quote: string;
  bucket: string;
  frequency: number;
  briefCount: number;
}

export type PartnerKind = "affiliate" | "creator" | "referral" | "agency";

export interface PartnerPayout {
  id: string;
  amountUsd: number;
  at: string;
  /** Sent by HQ, or paid in another way and noted here. */
  by: "stripe" | "outside";
}

export interface Partner {
  id: string;
  name: string;
  email: string;
  kind: PartnerKind;
  tier: string;
  code: string;
  commissionPct: number;
  status: "active" | "paused";
  portalToken: string;
  stripeConnectAccountId: string;
  payouts: PartnerPayout[];
  pendingPayout: {
    amountUsd: number;
    /** The Stripe account that HQ pays. Empty when somebody pays in another way. */
    destination: string;
    approved: boolean;
    error?: string;
  } | null;
  clicks: number;
  signups: number;
  conversions: number;
  revenueUsd: number;
  unpaidCommissionUsd: number;
  paidCommissionUsd: number;
}

export type RuleMetric =
  | "roas_below"
  | "roas_above"
  | "frequency_above"
  | "hidden_gem";

export interface AdRule {
  id: string;
  name: string;
  enabled: boolean;
  platforms: AdPlatformId[];
  metric: RuleMetric;
  threshold: number;
  minSpendUsd: number;
}

export interface AdRuleRun {
  id: string;
  at: string;
  triggered: number;
  actions: {
    ruleId: string;
    ruleName: string;
    target: string;
    action: string;
    needsApproval?: boolean;
  }[];
}

export interface HubConfig {
  currency: string;
  affiliatePct: number;
  recurringMonths: number;
  cookieWindowDays: number;
  optimizerCadence: OptimizerCadence;
  stripeConnectionId: string | null;
  payFromHq: boolean;
  extensionToken: string | null;
}

export interface MarketingHubSummary {
  id: string;
  name: string;
  domain: string;
  productId: string | null;
  status: "active" | "paused";
  visibility: "company" | "private";
  ownerId: string;
  /** Its numbers are made up, to show in the demo what Marketing does. */
  sample: boolean;
  updatedAt: string;
}

export interface MarketingHub extends MarketingHubSummary {
  currency: string;
  timeZone: string;
  monthlyBudgetUsd: number;
  targetRoas: number;
  targetCacUsd: number;
  accounts: AdAccount[];
  campaigns: AdCampaign[];
  creatives: AdCreative[];
  swipes: CompetitorSwipe[];
  objections: BuyerObjection[];
  partners: Partner[];
  rules: AdRule[];
  ruleRuns: AdRuleRun[];
  commissionConfig: HubConfig;
  /** What the person who looks at it may do. */
  can: {
    /** Change the hub, its campaigns and partners. */
    manage: boolean;
    /** Choose which accounts of the company it uses. */
    connect: boolean;
  };
}

/** What ads cost and brought in. What cannot be worked out is null. */
export interface Sums {
  spend: number;
  impressions: number;
  clicks: number;
  /** What the ad network says it sold, and for how much. */
  conversions: number;
  value: number;
  /** What HQ counted. */
  orders: number;
  revenue: number;
  roas: number | null;
  networkRoas: number | null;
  cpa: number | null;
  networkCpa: number | null;
}

export interface MarketingNumbers {
  currency: string;
  from: string;
  to: string;
  /** Where HQ's own count comes from. Null while nothing could tell it about a sale. */
  countedFrom: "sample" | "stripe" | "website" | null;
  /** The day on which it began. What the ads brought in before then is not in it. */
  countedSince: string | null;
  total: Sums;
  /** The same number of days before. Null without any. */
  before: Sums | null;
  campaigns: Record<string, Sums>;
  platforms: Partial<Record<AdPlatformId, Sums>>;
  days: (Sums & { day: string })[];
  otherCurrencies: Record<string, number>;
}

/** What came in last, for whoever sets up the website and Stripe. */
export interface Incoming {
  lastSeenAt: string | null;
  events: {
    id: string;
    eventType: string;
    clickSource: string;
    utmSource: string;
    utmCampaign: string;
    refCode: string;
    revenue: number;
    currency: string;
    at: string;
  }[];
  payments: {
    id: string;
    amount: number;
    refunded: number;
    currency: string;
    refCode: string;
    at: string;
  }[];
}
