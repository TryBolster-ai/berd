export type AdPlatformId =
  | "meta"
  | "google"
  | "bing"
  | "x"
  | "tiktok"
  | "linkedin"
  | "youtube";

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

export type TimeframeId = "7d" | "14d" | "30d" | "90d";
export type AttributionModelId =
  | "first_party"
  | "platform"
  | "first_click"
  | "linear";
export type OptimizerCadence = "manual" | "15m" | "hourly" | "6h";

export interface AdPlatformMeta {
  id: AdPlatformId;
  label: string;
  short: string;
  accent: string;
  authKind: string;
}

export const AD_PLATFORMS: readonly AdPlatformMeta[] = [
  {
    id: "meta",
    label: "Meta Ads",
    short: "Meta",
    accent: "#0866ff",
    authKind: "OAuth + CAPI",
  },
  {
    id: "google",
    label: "Google Ads",
    short: "Google",
    accent: "#2563eb",
    authKind: "OAuth + Enhanced Conv",
  },
  {
    id: "bing",
    label: "Microsoft / Bing",
    short: "Bing",
    accent: "#008373",
    authKind: "OAuth + UET",
  },
  {
    id: "x",
    label: "X (Twitter) Ads",
    short: "X Ads",
    accent: "#111111",
    authKind: "OAuth 2.0",
  },
  {
    id: "tiktok",
    label: "TikTok Ads",
    short: "TikTok",
    accent: "#e11d48",
    authKind: "OAuth + Events API",
  },
  {
    id: "youtube",
    label: "YouTube Ads",
    short: "YouTube",
    accent: "#dc2626",
    authKind: "Google Ads Video",
  },
  {
    id: "linkedin",
    label: "LinkedIn Ads",
    short: "LinkedIn",
    accent: "#0a66c2",
    authKind: "OAuth + CAPI",
  },
] as const;

export const PLATFORM_BY_ID: Record<AdPlatformId, AdPlatformMeta> =
  Object.fromEntries(AD_PLATFORMS.map((p) => [p.id, p])) as Record<
    AdPlatformId,
    AdPlatformMeta
  >;

export interface AdAccount {
  id: string;
  platform: AdPlatformId;
  name: string;
  accountId: string;
  status: "connected" | "disconnected";
  capiEnabled: boolean;
  pixelId: string;
  monthlySpend: number;
  lastSyncAt: string | null;
  emqScore?: number;
  syncStatus?: "ok" | "syncing" | "error" | "idle";
}

export interface AdSetAd {
  id: string;
  creativeId: string | null;
  code: string;
  name: string;
  ratio: string;
  status: "active" | "paused";
  roas?: number;
  hookRate?: number;
  holdRate?: number;
  utmUrl?: string;
}

export interface AdSet {
  id: string;
  name: string;
  audience: string;
  bidStrategy: string;
  dailyBudgetUsd: number;
  status: "active" | "paused";
  spendUsd: number;
  revenueUsd: number;
  attributedRoas: number;
  ads: AdSetAd[];
}

export interface AdCampaign {
  id: string;
  name: string;
  platform: AdPlatformId;
  objective: string;
  status: "active" | "paused";
  dailyBudgetUsd: number;
  spendUsd: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenueUsd: number;
  platformRoas: number;
  attributedRoas: number;
  cpaUsd: number;
  creativeIds: string[];
  adSets?: AdSet[];
}

export interface CreativeMedia {
  id?: string;
  url: string;
  storedName?: string;
  storage?: string;
  role?: string;
  filename: string;
  mimeType: string;
  kind: "video" | "image";
  sizeBytes?: number;
  durationSec?: number;
  uploadedAt?: string;
}

export type AiMediaProviderId = "nano_banana" | "veo" | "heygen";

export interface RetentionPoint {
  sec: number;
  pct: number;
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
  hookRate: number;
}

export interface CreativeShot {
  id: string;
  timecode: string;
  visual: string;
  notes: string;
  done: boolean;
}

export interface CreativeMetrics {
  spendUsd: number;
  revenueUsd: number;
  roas: number;
  cpaUsd: number;
  ctr: number;
  hookRate: number;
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
  media?: CreativeMedia | null;
  assets?: CreativeMedia[];
  shareToken?: string;
  retention?: RetentionPoint[];
  comments?: CreativeComment[];
  updatedAt: string;
}

export interface CompetitorSwipe {
  id: string;
  brand: string;
  platform: AdPlatformId;
  format: string;
  daysActive?: number;
  daysRunning?: number;
  hookText: string;
  angle: string;
  landingUrl?: string;
  url?: string;
  thumbnail?: string | null;
  notes: string;
  savedAt: string;
}

export interface BuyerObjection {
  id: string;
  source: string;
  quote: string;
  bucket: string;
  frequency: number;
  briefCount: number;
}

export interface PartnerPayoutReceipt {
  id: string;
  amountUsd: number;
  destination: string;
  mode: string;
  escalationId?: string;
  at: string;
}

export interface AffiliatePartner {
  id: string;
  name: string;
  email: string;
  kind: "affiliate" | "creator" | "referral" | "agency";
  tier: string;
  code: string;
  commissionPct: number;
  flatPayoutUsd?: number;
  clicks: number;
  signups: number;
  conversions: number;
  revenueUsd: number;
  unpaidCommissionUsd: number;
  paidCommissionUsd: number;
  status: "active" | "payout_queued" | "paused";
  portalToken?: string;
  stripeConnectAccountId?: string;
  pendingEscalationId?: string | null;
  payouts?: PartnerPayoutReceipt[];
}

export interface AdAutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  platforms: AdPlatformId[];
  condition: string;
  metric: "roas_below" | "roas_above" | "frequency_above" | "hidden_gem";
  threshold: number;
  minSpendUsd: number;
  action: "pause_creative" | "scale_budget_20" | "spawn_hook_iteration";
  requireApproval: boolean;
  lastTriggeredAt: string | null;
  triggerCount: number;
}

export interface AdRuleRun {
  id: string;
  at: string;
  triggered: number;
  actions: Array<{
    ruleId: string;
    ruleName: string;
    target: string;
    action: string;
    needsApproval?: boolean;
    at: string;
  }>;
}

export interface CommissionConfig {
  affiliatePct: number;
  recurringMonths: number;
  customerCreditUsd: number;
  cookieWindowDays: number;
  requireApprovalForPayouts: boolean;
  optimizerCadence?: OptimizerCadence;
  extensionToken?: string;
  storageConfig?: {
    bucket?: string;
    endpoint?: string;
    region?: string;
    cdnPublicUrl?: string;
  } | null;
  aiProviders?: {
    nano_banana?: boolean;
    veo?: boolean;
    heygen?: boolean;
  };
  stripeConnected?: boolean;
}

export interface MarketingEvent {
  id: string;
  hubId: string;
  eventType: string;
  sessionId: string;
  clickId: string;
  clickSource: string;
  utmSource: string;
  utmCampaign: string;
  utmContent: string;
  refCode: string;
  revenueUsd: number;
  currency: string;
  emqScore: number;
  createdAt: string;
}

export interface MarketingHubSummary {
  id: string;
  name: string;
  domain: string;
  productId: string | null;
  status: "active" | "paused";
  visibility: "company" | "private";
  ownerId: string;
  monthlyBudgetUsd: number;
  targetRoas: number;
  targetCacUsd: number;
  totalSpendUsd: number;
  totalRevenueUsd: number;
  blendedRoas: number;
  connectedPlatforms: AdPlatformId[];
  activeCreatives: number;
  pendingPayouts: number;
  updatedAt: string;
}

export interface MarketingHub {
  id: string;
  name: string;
  domain: string;
  productId: string | null;
  status: "active" | "paused";
  monthlyBudgetUsd: number;
  targetRoas: number;
  targetCacUsd: number;
  autoScaleLimitUsd: number;
  accounts: AdAccount[];
  campaigns: AdCampaign[];
  creatives: AdCreative[];
  swipes: CompetitorSwipe[];
  objections: BuyerObjection[];
  partners: AffiliatePartner[];
  rules: AdAutomationRule[];
  ruleRuns: AdRuleRun[];
  commissionConfig: CommissionConfig;
  ownerId: string;
  visibility: "company" | "private";
  members: Array<{ personId: string; role: string }>;
  createdAt: string;
  updatedAt: string;
}
