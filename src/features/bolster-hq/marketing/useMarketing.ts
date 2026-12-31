import { toast } from "sonner";
import { create } from "zustand";
import { callHqServer, resolveControlPlaneBaseUrl } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import type {
  AdAutomationRule,
  AdCampaign,
  AdCreative,
  AdPlatformId,
  AdRuleRun,
  AffiliatePartner,
  AiMediaProviderId,
  AttributionModelId,
  BuyerObjection,
  CompetitorSwipe,
  CreativeComment,
  CreativeMedia,
  MarketingEvent,
  MarketingHub,
  MarketingHubSummary,
  MarketingTabId,
  OptimizerCadence,
  TimeframeId,
} from "./types";

/** Resolves a public backend marketing URL (pixel, media stream, creator/partner portal). */
export function resolveMarketingPublicUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base =
    resolveControlPlaneBaseUrl(useBolsterHqStore.getState().controlPlaneUrl) ||
    (typeof window !== "undefined" ? window.location.origin : "");
  return `${base.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/marketing${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

function summarize(hub: MarketingHub): MarketingHubSummary {
  const totalSpend = hub.campaigns.reduce((s, c) => s + (c.spendUsd || 0), 0);
  const totalRev =
    hub.campaigns.reduce((s, c) => s + (c.revenueUsd || 0), 0) +
    hub.partners.reduce((s, p) => s + (p.revenueUsd || 0), 0);
  return {
    id: hub.id,
    name: hub.name,
    domain: hub.domain,
    productId: hub.productId,
    status: hub.status,
    visibility: hub.visibility,
    ownerId: hub.ownerId,
    monthlyBudgetUsd: hub.monthlyBudgetUsd,
    targetRoas: hub.targetRoas,
    targetCacUsd: hub.targetCacUsd,
    totalSpendUsd: Math.round(totalSpend),
    totalRevenueUsd: Math.round(totalRev),
    blendedRoas:
      totalSpend > 0 ? Number((totalRev / totalSpend).toFixed(2)) : 0,
    connectedPlatforms: hub.accounts
      .filter((a) => a.status === "connected")
      .map((a) => a.platform),
    activeCreatives: hub.creatives.filter(
      (c) => c.stage === "live" || c.stage === "winner",
    ).length,
    pendingPayouts: hub.partners.filter((p) => p.unpaidCommissionUsd > 0)
      .length,
    updatedAt: hub.updatedAt,
  };
}

/** Local starter hub so offline/demo preview is immediately populated and interactive
    even when unauthenticated against the HQ server. */
function makeLocalStarterHub(
  id = "mkt-growth-factory",
  name = "Growth & Ad Factory",
  domain = "bolsterbuilt.com",
): MarketingHub {
  const now = new Date().toISOString();
  return {
    id,
    name,
    domain,
    productId: null,
    status: "active",
    monthlyBudgetUsd: 25000,
    targetRoas: 3.2,
    targetCacUsd: 140,
    autoScaleLimitUsd: 500,
    ownerId: "elena",
    visibility: "company",
    members: [],
    createdAt: now,
    updatedAt: now,
    accounts: [
      {
        id: "acc-meta",
        platform: "meta",
        name: "Meta Business · Bolster Main",
        accountId: "act_884102944",
        status: "connected",
        capiEnabled: true,
        pixelId: "px_meta_90412",
        monthlySpend: 9420,
        lastSyncAt: now,
      },
      {
        id: "acc-google",
        platform: "google",
        name: "Google Ads · Search & YouTube",
        accountId: "412-890-3318",
        status: "connected",
        capiEnabled: true,
        pixelId: "AW-11048291",
        monthlySpend: 6840,
        lastSyncAt: now,
      },
      {
        id: "acc-bing",
        platform: "bing",
        name: "Microsoft / Bing Ads · High-Intent",
        accountId: "BING-772910",
        status: "connected",
        capiEnabled: true,
        pixelId: "uet_448912",
        monthlySpend: 2150,
        lastSyncAt: now,
      },
      {
        id: "acc-x",
        platform: "x",
        name: "X Ads · Founder & Trades Feed",
        accountId: "18ce55k9x1",
        status: "connected",
        capiEnabled: false,
        pixelId: "tw_o92ks",
        monthlySpend: 1620,
        lastSyncAt: now,
      },
      {
        id: "acc-tiktok",
        platform: "tiktok",
        name: "TikTok Ads · UGC Jobsite Spark",
        accountId: "73190482112",
        status: "connected",
        capiEnabled: true,
        pixelId: "tt_88120a",
        monthlySpend: 3180,
        lastSyncAt: now,
      },
      {
        id: "acc-youtube",
        platform: "youtube",
        name: "YouTube In-Stream & Shorts",
        accountId: "YT-412-890",
        status: "connected",
        capiEnabled: true,
        pixelId: "AW-11048291",
        monthlySpend: 1940,
        lastSyncAt: now,
      },
      {
        id: "acc-linkedin",
        platform: "linkedin",
        name: "LinkedIn Ads · Commercial GCs",
        accountId: "510293841",
        status: "disconnected",
        capiEnabled: false,
        pixelId: "",
        monthlySpend: 0,
        lastSyncAt: null,
      },
    ],
    campaigns: [
      {
        id: "cmp-meta-ugc",
        name: "Meta · Advantage+ UGC Jobsite Quotes",
        platform: "meta",
        objective: "Conversions",
        status: "active",
        dailyBudgetUsd: 420,
        spendUsd: 5840,
        impressions: 342000,
        clicks: 9410,
        conversions: 58,
        revenueUsd: 24940,
        platformRoas: 4.82,
        attributedRoas: 4.27,
        cpaUsd: 100.69,
        creativeIds: ["cr-1", "cr-2"],
      },
      {
        id: "cmp-meta-retarget",
        name: "Meta · 14d Demo & Pricing Retargeting",
        platform: "meta",
        objective: "Retargeting",
        status: "active",
        dailyBudgetUsd: 180,
        spendUsd: 3580,
        impressions: 128000,
        clicks: 4120,
        conversions: 31,
        revenueUsd: 13020,
        platformRoas: 4.15,
        attributedRoas: 3.64,
        cpaUsd: 115.48,
        creativeIds: ["cr-3"],
      },
      {
        id: "cmp-google-search",
        name: "Google · High-Intent Contractor Estimating Search",
        platform: "google",
        objective: "Search",
        status: "active",
        dailyBudgetUsd: 290,
        spendUsd: 6840,
        impressions: 91200,
        clicks: 5490,
        conversions: 64,
        revenueUsd: 29440,
        platformRoas: 4.61,
        attributedRoas: 4.3,
        cpaUsd: 106.88,
        creativeIds: ["cr-4"],
      },
      {
        id: "cmp-bing-exact",
        name: "Microsoft / Bing · Exact Match Remodel Software",
        platform: "bing",
        objective: "Search",
        status: "active",
        dailyBudgetUsd: 95,
        spendUsd: 2150,
        impressions: 42400,
        clicks: 2380,
        conversions: 23,
        revenueUsd: 10350,
        platformRoas: 5.05,
        attributedRoas: 4.81,
        cpaUsd: 93.48,
        creativeIds: ["cr-4"],
      },
      {
        id: "cmp-x-founder",
        name: "X · Founder Loom Breakdown Thread Promoted",
        platform: "x",
        objective: "Traffic & Trials",
        status: "active",
        dailyBudgetUsd: 80,
        spendUsd: 1620,
        impressions: 215000,
        clicks: 3890,
        conversions: 11,
        revenueUsd: 4620,
        platformRoas: 3.25,
        attributedRoas: 2.85,
        cpaUsd: 147.27,
        creativeIds: ["cr-5"],
      },
      {
        id: "cmp-tiktok-spark",
        name: "TikTok · Spark Ads Field Demo Tests",
        platform: "tiktok",
        objective: "Conversions",
        status: "active",
        dailyBudgetUsd: 150,
        spendUsd: 3180,
        impressions: 412000,
        clicks: 7650,
        conversions: 27,
        revenueUsd: 11340,
        platformRoas: 4.1,
        attributedRoas: 3.57,
        cpaUsd: 117.78,
        creativeIds: ["cr-1", "cr-6"],
      },
      {
        id: "cmp-yt-shorts",
        name: "YouTube · 30s Split-Screen Takeoff Demo",
        platform: "youtube",
        objective: "Video Conversions",
        status: "active",
        dailyBudgetUsd: 110,
        spendUsd: 1940,
        impressions: 184000,
        clicks: 2640,
        conversions: 16,
        revenueUsd: 7040,
        platformRoas: 3.92,
        attributedRoas: 3.63,
        cpaUsd: 121.25,
        creativeIds: ["cr-2"],
      },
    ],
    creatives: [
      {
        id: "cr-1",
        code: "AD-104",
        title: "60-Second Truck-Cab Estimate (Split Screen)",
        stage: "winner",
        format: "UGC Video",
        productionMode: "ugc",
        angle: "Stop losing Sundays to spreadsheet quotes",
        owner: "Elena Brooks",
        creator: "Jake Miller (GC Creator)",
        ratios: ["9:16", "4:5"],
        platforms: ["meta", "tiktok"],
        parentId: null,
        iterationNote: "Original hero winner",
        landingUrl: `https://${domain}/demo`,
        cta: "Book 10-min walkthrough",
        hooks: [
          {
            id: "h-1a",
            label: "Hook A · Pattern interrupt",
            visual: "Ripping paper estimate pad on truck dash",
            line: "If you're still quoting kitchens at 9 PM on Sunday, watch this.",
            overlay: "STOP QUOTING ON SUNDAYS",
            hookRate: 44.2,
          },
          {
            id: "h-1b",
            label: "Hook B · Numbers callout",
            visual: "Timer counting up to 00:58 while tapping room specs",
            line: "Watch me price a $48,000 kitchen remodel before leaving the driveway.",
            overlay: "$48K QUOTE IN 58 SECONDS",
            hookRate: 41.8,
          },
        ],
        shots: [
          {
            id: "s-1",
            timecode: "0:00–0:03",
            visual: "Truck cab hook shot + audio snap",
            notes: "Shoot 3 hook takes back-to-back",
            done: true,
          },
          {
            id: "s-2",
            timecode: "0:03–0:14",
            visual: "Over-the-shoulder iPad screen recording",
            notes: "Toggle optional upgrades live",
            done: true,
          },
          {
            id: "s-3",
            timecode: "0:14–0:24",
            visual: "Homeowner e-sign + Stripe deposit badge",
            notes: "Zoom on confirmation",
            done: true,
          },
        ],
        metrics: {
          spendUsd: 4920,
          revenueUsd: 22630,
          roas: 4.6,
          cpaUsd: 94.6,
          ctr: 3.12,
          hookRate: 43.4,
          holdRate: 49.2,
          frequency: 2.1,
          conversions: 52,
        },
        updatedAt: now,
      },
      {
        id: "cr-2",
        code: "AD-109",
        title: "Interactive Upgrades = +24% Higher Ticket",
        stage: "live",
        format: "Product Demo",
        productionMode: "ai",
        angle: "Let homeowners upgrade themselves without awkward upsells",
        owner: "@marketing",
        creator: "AI Video Studio",
        ratios: ["9:16", "16:9", "1:1"],
        platforms: ["meta", "youtube"],
        parentId: null,
        iterationNote:
          "Hidden gem: 51.8% hold rate, low 22.4% hook — swap opening 3s",
        landingUrl: `https://${domain}/interactive-quotes`,
        cta: "See interactive quote live",
        hooks: [
          {
            id: "h-2a",
            label: "Hook A · UI Reveal",
            visual: "Zoom onto checkbox adding $8,400 cabinetry upgrade",
            line: "Homeowners upgrade themselves 38% of the time when you let them click.",
            overlay: "+24% AVG JOB SIZE",
            hookRate: 21.8,
          },
        ],
        shots: [
          {
            id: "s-21",
            timecode: "0:00–0:03",
            visual: "Hook contrast split-screen",
            notes: "Test bolder motion opening",
            done: true,
          },
          {
            id: "s-22",
            timecode: "0:03–0:18",
            visual: "Live option picker toggling Good / Better / Best",
            notes: "Highlight total climbing",
            done: true,
          },
        ],
        metrics: {
          spendUsd: 2860,
          revenueUsd: 11154,
          roas: 3.9,
          cpaUsd: 114.4,
          ctr: 2.34,
          hookRate: 22.4,
          holdRate: 51.8,
          frequency: 1.9,
          conversions: 25,
        },
        updatedAt: now,
      },
      {
        id: "cr-3",
        code: "AD-112",
        title: "Founder Objection Buster: 'Too Busy to Switch'",
        stage: "live",
        format: "Founder Talking Head",
        productionMode: "ugc",
        angle: "14-day done-for-you pricebook migration",
        owner: "Priya Patel",
        creator: "Founder Studio Cam",
        ratios: ["4:5", "1:1"],
        platforms: ["meta"],
        parentId: null,
        iterationNote: "Retargeting frequency climbing (3.6)",
        landingUrl: `https://${domain}/migration`,
        cta: "Claim free migration",
        hooks: [
          {
            id: "h-3a",
            label: "Hook A · Direct callout",
            visual: "Founder holding printed Excel spreadsheet",
            line: "Don't migrate your pricebook yourself — hand us your ugly Excel sheet.",
            overlay: "WE MIGRATE YOUR EXCEL",
            hookRate: 35.6,
          },
        ],
        shots: [
          {
            id: "s-31",
            timecode: "0:00–0:03",
            visual: "Founder walking past whiteboard",
            notes: "Lav mic",
            done: true,
          },
          {
            id: "s-32",
            timecode: "0:03–0:20",
            visual: "3-step migration overlay",
            notes: "Show 14-day guarantee",
            done: true,
          },
        ],
        metrics: {
          spendUsd: 3580,
          revenueUsd: 13020,
          roas: 3.64,
          cpaUsd: 115.5,
          ctr: 2.85,
          hookRate: 35.6,
          holdRate: 33.4,
          frequency: 3.6,
          conversions: 31,
        },
        updatedAt: now,
      },
      {
        id: "cr-4",
        code: "AD-115",
        title: "Search RSA Pack · Construction Estimating Software",
        stage: "winner",
        format: "Search RSA",
        productionMode: "ai",
        angle: "High-intent commercial & residential estimators",
        owner: "@ads-optimizer",
        creator: "@ads-optimizer Copy Matrix",
        ratios: ["1:1"],
        platforms: ["google", "bing"],
        parentId: null,
        iterationNote: "Pinned headline 1 + sitelink extensions active",
        landingUrl: `https://${domain}/estimating`,
        cta: "Start free trial",
        hooks: [
          {
            id: "h-4a",
            label: "Headline 1",
            visual: "SERP Copy",
            line: "Interactive Construction Estimates | Win 34% More Bids",
            overlay: "Google & Bing Exact",
            hookRate: 39.0,
          },
        ],
        shots: [],
        metrics: {
          spendUsd: 8990,
          revenueUsd: 39790,
          roas: 4.43,
          cpaUsd: 103.3,
          ctr: 5.88,
          hookRate: 39.0,
          holdRate: 46.5,
          frequency: 1.4,
          conversions: 87,
        },
        updatedAt: now,
      },
      {
        id: "cr-5",
        code: "AD-118",
        title: "X Native Thread · 6-Crew Roofer Case Study",
        stage: "live",
        format: "Sponsored Post",
        productionMode: "ai",
        angle: "Close rate jumped 22% → 37% in 45 days",
        owner: "Elena Brooks",
        creator: "@marketing",
        ratios: ["16:9", "1:1"],
        platforms: ["x"],
        parentId: null,
        iterationNote: "Testing native video clip vs static chart",
        landingUrl: `https://${domain}/case-studies/oakridge`,
        cta: "Read breakdown",
        hooks: [
          {
            id: "h-5a",
            label: "Lead post",
            visual: "Margin comparison graphic",
            line: "A 6-crew roofer ditched static PDFs. Close rate jumped from 22% to 37% in 45 days.",
            overlay: "22% → 37% CLOSE RATE",
            hookRate: 28.4,
          },
        ],
        shots: [],
        metrics: {
          spendUsd: 1620,
          revenueUsd: 4620,
          roas: 2.85,
          cpaUsd: 147.3,
          ctr: 1.81,
          hookRate: 28.4,
          holdRate: 41.2,
          frequency: 2.3,
          conversions: 11,
        },
        updatedAt: now,
      },
      {
        id: "cr-6",
        code: "AD-121",
        title: "Generic Feature Montage (Low Hook / Low Hold)",
        stage: "live",
        format: "Product Demo",
        productionMode: "ai",
        angle: "All-in-one software overview",
        owner: "@marketing",
        creator: "Studio Cut",
        ratios: ["9:16"],
        platforms: ["tiktok"],
        parentId: null,
        iterationNote: "Bleeder flagged by Kill rule",
        landingUrl: `https://${domain}/`,
        cta: "Learn more",
        hooks: [
          {
            id: "h-6a",
            label: "Hook A · Logo intro",
            visual: "Animated logo reveal for 2.5s",
            line: "Meet the all-in-one platform for modern teams.",
            overlay: "ALL-IN-ONE",
            hookRate: 14.2,
          },
        ],
        shots: [],
        metrics: {
          spendUsd: 420,
          revenueUsd: 420,
          roas: 1.0,
          cpaUsd: 210.0,
          ctr: 0.72,
          hookRate: 14.2,
          holdRate: 21.5,
          frequency: 2.8,
          conversions: 2,
        },
        updatedAt: now,
      },
      {
        id: "cr-7",
        code: "AD-124",
        title: "AD-104 v2 · 'Homeowner Ghosted You' Hook Swap",
        stage: "produce",
        format: "UGC Video",
        productionMode: "ugc",
        angle: "Eliminate quote ghosting with live view alerts",
        owner: "Elena Brooks",
        creator: "Tasha Gomez (Remodel Creator)",
        ratios: ["9:16", "4:5"],
        platforms: ["meta", "tiktok", "youtube"],
        parentId: "cr-1",
        iterationNote: "Filming 3 new 3s hooks onto AD-104's winning body",
        landingUrl: `https://${domain}/demo`,
        cta: "Try live quote alerts",
        hooks: [
          {
            id: "h-7a",
            label: "Hook A · Phone ping",
            visual:
              "Phone lighting up: 'Homeowner viewed Kitchen Estimate 4 times'",
            line: "Ever wonder if a homeowner even opened your quote? Watch this.",
            overlay: "OPENED 4x · JUST NOW",
            hookRate: 0,
          },
          {
            id: "h-7b",
            label: "Hook B · Ghosting callout",
            visual: "Creator shaking head at unanswered follow-up text",
            line: "Stop sending 'just checking in' texts after quoting a job.",
            overlay: "NO MORE 'JUST CHECKING IN'",
            hookRate: 0,
          },
        ],
        shots: [
          {
            id: "s-71",
            timecode: "0:00–0:03",
            visual: "Record both 3s hooks outdoors",
            notes: "Vertical 9:16 native framing",
            done: true,
          },
          {
            id: "s-72",
            timecode: "0:03–0:15",
            visual: "Splice proven AD-104 screen demo body",
            notes: "Editor template v3",
            done: false,
          },
          {
            id: "s-73",
            timecode: "0:15–0:24",
            visual: "Live notification ping + callback win",
            notes: "Add crisp SFX",
            done: false,
          },
        ],
        metrics: {
          spendUsd: 0,
          revenueUsd: 0,
          roas: 0,
          cpaUsd: 0,
          ctr: 0,
          hookRate: 0,
          holdRate: 0,
          frequency: 0,
          conversions: 0,
        },
        updatedAt: now,
      },
      {
        id: "cr-8",
        code: "AD-126",
        title: "Brand-Locked Static Carousel · 5 Pricing Mistakes",
        stage: "qa",
        format: "Static Carousel",
        productionMode: "ai",
        angle: "Margin leaks on allowances & change orders",
        owner: "@designer",
        creator: "@marketing + Design Canvas",
        ratios: ["4:5", "1:1"],
        platforms: ["meta", "linkedin"],
        parentId: null,
        iterationNote: "Waiting final brand typography sign-off",
        landingUrl: `https://${domain}/change-orders`,
        cta: "Download checklist",
        hooks: [
          {
            id: "h-8a",
            label: "Slide 1",
            visual: "Pitch + Level Yellow stat card",
            line: "5 change-order leaks costing GCs $4,200/month.",
            overlay: "$4,200/MO MARGIN LEAK",
            hookRate: 0,
          },
        ],
        shots: [],
        metrics: {
          spendUsd: 0,
          revenueUsd: 0,
          roas: 0,
          cpaUsd: 0,
          ctr: 0,
          hookRate: 0,
          holdRate: 0,
          frequency: 0,
          conversions: 0,
        },
        updatedAt: now,
      },
    ],
    swipes: [
      {
        id: "sw-1",
        brand: "JobTread",
        platform: "meta",
        format: "UGC Video",
        daysActive: 74,
        hookText:
          "POV: You finish a full residential estimate before pulling out of the driveway.",
        angle: "Speed-to-quote in the field",
        landingUrl: "https://jobtread.com/demo",
        notes:
          "74 days active = proven evergreen winner. Beat it with live interactive homeowner upgrades.",
        savedAt: now,
      },
      {
        id: "sw-2",
        brand: "ServiceTitan",
        platform: "youtube",
        format: "Founder Talking Head",
        daysActive: 52,
        hookText:
          "Why the top 5% of trade shops never hand out a single-price PDF.",
        angle: "Good / Better / Best pricing psychology",
        landingUrl: "https://servicetitan.com",
        notes:
          "Counter with interactive self-serve pricing without 6-month enterprise setup.",
        savedAt: now,
      },
      {
        id: "sw-3",
        brand: "Ramp Style",
        platform: "x",
        format: "Sponsored Post",
        daysActive: 39,
        hookText:
          "We timed 20 contractors building a $50K bathroom quote. Here's where 4 hours vanished.",
        angle: "Data-backed teardown thread",
        landingUrl: "https://ramp.com",
        notes: "Native chart card drives huge bookmark velocity on X.",
        savedAt: now,
      },
      {
        id: "sw-4",
        brand: "Housecall Pro",
        platform: "tiktok",
        format: "UGC Video",
        daysActive: 61,
        hookText:
          "3 apps every solo contractor deletes after their first $1M year.",
        angle: "Tool consolidation listicle",
        landingUrl: "https://housecallpro.com",
        notes: "Strong >40% thumbstop format for Spark Ads.",
        savedAt: now,
      },
    ],
    objections: [
      {
        id: "obj-1",
        source: "Sales call · Gong",
        quote:
          "I already have 400 line items in Excel — switching sounds like a weekend nightmare.",
        bucket: "Onboarding friction",
        frequency: 19,
        briefCount: 1,
      },
      {
        id: "obj-2",
        source: "Support ticket",
        quote:
          "My crew in the field won't use anything complicated on their phones.",
        bucket: "Field simplicity",
        frequency: 14,
        briefCount: 0,
      },
      {
        id: "obj-3",
        source: "Meta ad comment",
        quote:
          "Homeowners just take my detailed quote and shop it to a cheaper guy.",
        bucket: "Price shopping",
        frequency: 27,
        briefCount: 1,
      },
      {
        id: "obj-4",
        source: "G2 review",
        quote:
          "Change orders always fall through the cracks and eat our profit margin.",
        bucket: "Margin protection",
        frequency: 11,
        briefCount: 1,
      },
    ],
    partners: [
      {
        id: "pt-1",
        name: "BuildShow Media (Matt B.)",
        email: "partners@buildshow.example",
        kind: "affiliate",
        tier: "Gold · 25% recurring",
        code: "buildshow",
        commissionPct: 25,
        clicks: 3840,
        signups: 142,
        conversions: 38,
        revenueUsd: 34200,
        unpaidCommissionUsd: 1850,
        paidCommissionUsd: 6700,
        status: "active",
      },
      {
        id: "pt-2",
        name: "Jake Miller (UGC Creator)",
        email: "jake@fieldcreator.example",
        kind: "creator",
        tier: "Creator · $350/vid + 10%",
        code: "jakemiller",
        commissionPct: 10,
        clicks: 2190,
        signups: 84,
        conversions: 19,
        revenueUsd: 15200,
        unpaidCommissionUsd: 920,
        paidCommissionUsd: 3100,
        status: "active",
      },
      {
        id: "pt-3",
        name: "Oakridge Remodeling (Customer)",
        email: "ops@oakridge.example",
        kind: "referral",
        tier: "Customer · $150 credit",
        code: "oakridge",
        commissionPct: 0,
        flatPayoutUsd: 150,
        clicks: 410,
        signups: 18,
        conversions: 7,
        revenueUsd: 8960,
        unpaidCommissionUsd: 300,
        paidCommissionUsd: 750,
        status: "active",
      },
      {
        id: "pt-4",
        name: "Apex Contractor Coaching",
        email: "team@apexcoaching.example",
        kind: "agency",
        tier: "Agency · 20% recurring",
        code: "apexgc",
        commissionPct: 20,
        clicks: 1620,
        signups: 67,
        conversions: 24,
        revenueUsd: 22800,
        unpaidCommissionUsd: 1140,
        paidCommissionUsd: 3420,
        status: "active",
      },
    ],
    rules: [
      {
        id: "rl-1",
        name: "Kill bleeder creatives",
        enabled: true,
        platforms: ["meta", "tiktok", "x", "youtube"],
        condition: "Spend >= $300 AND ROAS < 1.5x",
        metric: "roas_below",
        threshold: 1.5,
        minSpendUsd: 300,
        action: "pause_creative",
        requireApproval: false,
        lastTriggeredAt: null,
        triggerCount: 2,
      },
      {
        id: "rl-2",
        name: "Scale winning ad sets (+20%)",
        enabled: true,
        platforms: ["meta", "google", "bing", "tiktok"],
        condition: "Attributed ROAS >= 3.8x AND Spend >= $1,500",
        metric: "roas_above",
        threshold: 3.8,
        minSpendUsd: 1500,
        action: "scale_budget_20",
        requireApproval: true,
        lastTriggeredAt: null,
        triggerCount: 4,
      },
      {
        id: "rl-3",
        name: "Creative fatigue → spawn Hook v2 brief",
        enabled: true,
        platforms: ["meta", "tiktok"],
        condition: "Frequency >= 3.2",
        metric: "frequency_above",
        threshold: 3.2,
        minSpendUsd: 500,
        action: "spawn_hook_iteration",
        requireApproval: false,
        lastTriggeredAt: null,
        triggerCount: 1,
      },
      {
        id: "rl-4",
        name: "Hidden gem detector (Low Hook, High Hold)",
        enabled: true,
        platforms: ["meta", "tiktok", "youtube"],
        condition: "Hook Rate < 25% AND Hold Rate >= 42%",
        metric: "hidden_gem",
        threshold: 42,
        minSpendUsd: 500,
        action: "spawn_hook_iteration",
        requireApproval: false,
        lastTriggeredAt: null,
        triggerCount: 1,
      },
    ],
    ruleRuns: [],
    commissionConfig: {
      affiliatePct: 20,
      recurringMonths: 12,
      customerCreditUsd: 150,
      cookieWindowDays: 60,
      requireApprovalForPayouts: true,
    },
  };
}

interface MarketingState {
  hubs: MarketingHubSummary[];
  details: Record<string, MarketingHub>;
  eventsByHub: Record<string, { events: MarketingEvent[]; avgEmq: number }>;
  loaded: boolean;
  activeId: string | null;
  activeTab: MarketingTabId;
  timeframe: TimeframeId;
  attributionModel: AttributionModelId;
  addDialogOpen: boolean;

  refresh: () => Promise<void>;
  loadHub: (id: string) => Promise<MarketingHub | null>;
  loadEvents: (id: string) => Promise<void>;
  setTab: (tab: MarketingTabId) => void;
  setTimeframe: (tf: TimeframeId) => void;
  setAttributionModel: (model: AttributionModelId) => void;
  setAddDialogOpen: (open: boolean) => void;
  applyLocalUpdate: (
    id: string,
    updater: (hub: MarketingHub) => MarketingHub,
  ) => void;
}

export const useMarketing = create<MarketingState>((set, get) => ({
  hubs: [],
  details: {},
  eventsByHub: {},
  loaded: false,
  activeId: null,
  activeTab: "overview",
  timeframe: "30d",
  attributionModel: "first_party",
  addDialogOpen: false,

  refresh: async () => {
    try {
      const res = await call<{ hubs: MarketingHubSummary[] }>("GET", "");
      if (Array.isArray(res?.hubs)) {
        set((s) => ({
          hubs: res.hubs,
          loaded: true,
          activeId:
            s.activeId && res.hubs.some((h) => h.id === s.activeId)
              ? s.activeId
              : (res.hubs[0]?.id ?? null),
        }));
        return;
      }
    } catch {
      // Server unreachable; keep current in-memory hubs
    }
    set({ loaded: true });
  },

  loadHub: async (id) => {
    try {
      const res = await call<{
        hub: MarketingHub;
        summary: MarketingHubSummary;
      }>("GET", `/${encodeURIComponent(id)}`);
      if (res?.hub) {
        set((s) => ({
          details: { ...s.details, [id]: res.hub },
          hubs: s.hubs.some((h) => h.id === id)
            ? s.hubs.map((h) => (h.id === id ? res.summary : h))
            : [res.summary, ...s.hubs],
        }));
        return res.hub;
      }
    } catch {
      // Return local cached hub when offline/demo
    }
    return get().details[id] ?? null;
  },

  setTab: (activeTab) => set({ activeTab }),
  setTimeframe: (timeframe) => set({ timeframe }),
  setAttributionModel: (attributionModel) => set({ attributionModel }),
  setAddDialogOpen: (addDialogOpen) => set({ addDialogOpen }),

  loadEvents: async (id) => {
    try {
      const res = await call<{ events: MarketingEvent[]; avgEmq: number }>(
        "GET",
        `/${encodeURIComponent(id)}/events`,
      );
      if (res) {
        set((s) => ({
          eventsByHub: {
            ...s.eventsByHub,
            [id]: { events: res.events ?? [], avgEmq: res.avgEmq ?? 8.9 },
          },
        }));
      }
    } catch {
      // Keep cached
    }
  },

  applyLocalUpdate: (id, updater) => {
    set((s) => {
      const cur = s.details[id];
      if (!cur) return s;
      const next = { ...updater(cur), updatedAt: new Date().toISOString() };
      const sum = summarize(next);
      return {
        details: { ...s.details, [id]: next },
        hubs: s.hubs.map((h) => (h.id === id ? sum : h)),
      };
    });
  },
}));

export function openMarketing(id?: string, tab?: MarketingTabId) {
  const state = useMarketing.getState();
  const targetId = id ?? state.activeId ?? state.hubs[0]?.id ?? null;
  if (targetId) {
    useMarketing.setState({
      activeId: targetId,
      ...(tab ? { activeTab: tab } : {}),
    });
    void useMarketing.getState().loadHub(targetId);
  }
  useBolsterHqStore.getState().switchView("marketing");
}

export function connectMarketing() {
  const load = () => {
    void useMarketing.getState().refresh();
  };
  load();
  const offConn = onRealtime("connected", load);
  const offMkt = onRealtime("marketing_changed", () => {
    const activeId = useMarketing.getState().activeId;
    void useMarketing.getState().refresh();
    if (activeId) void useMarketing.getState().loadHub(activeId);
  });
  return () => {
    offConn();
    offMkt();
  };
}

function syncHubResponse(hub: MarketingHub) {
  const sum = summarize(hub);
  useMarketing.setState((s) => ({
    details: { ...s.details, [hub.id]: hub },
    hubs: s.hubs.some((h) => h.id === hub.id)
      ? s.hubs.map((h) => (h.id === hub.id ? sum : h))
      : [sum, ...s.hubs],
  }));
}

export const marketingApi = {
  createHub: async (input: {
    name: string;
    domain: string;
    monthlyBudgetUsd: number;
    targetRoas: number;
    targetCacUsd: number;
    visibility: "company" | "private";
    withStarterData?: boolean;
  }): Promise<MarketingHub> => {
    try {
      const res = await call<{ hub: MarketingHub }>("POST", "", input);
      syncHubResponse(res.hub);
      return res.hub;
    } catch {
      const id = `mkt-${Date.now().toString(36)}`;
      const local = makeLocalStarterHub(id, input.name, input.domain);
      local.monthlyBudgetUsd = input.monthlyBudgetUsd;
      local.targetRoas = input.targetRoas;
      local.targetCacUsd = input.targetCacUsd;
      local.visibility = input.visibility;
      if (input.withStarterData === false) {
        local.campaigns = [];
        local.creatives = [];
        local.swipes = [];
        local.partners = [];
      }
      syncHubResponse(local);
      return local;
    }
  },

  updateHub: async (id: string, patch: Partial<MarketingHub>) => {
    useMarketing.getState().applyLocalUpdate(id, (h) => ({ ...h, ...patch }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "PATCH",
        `/${encodeURIComponent(id)}`,
        patch,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Optimistic local state retained
    }
  },

  connectAccount: async (
    hubId: string,
    payload: {
      platform: AdPlatformId;
      name?: string;
      accountId?: string;
      pixelId?: string;
      accessToken?: string;
      capiEnabled?: boolean;
      status?: "connected" | "disconnected";
    },
  ) => {
    const now = new Date().toISOString();
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      accounts: h.accounts.map((a) =>
        a.platform === payload.platform
          ? {
              ...a,
              name: payload.name || a.name,
              accountId: payload.accountId ?? a.accountId,
              pixelId: payload.pixelId ?? a.pixelId,
              capiEnabled: payload.capiEnabled ?? a.capiEnabled,
              status: payload.status ?? "connected",
              lastSyncAt: payload.status === "disconnected" ? null : now,
            }
          : a,
      ),
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/accounts`,
        payload,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep optimistic state in demo mode
    }
  },

  createCreative: async (hubId: string, input: Partial<AdCreative>) => {
    const now = new Date().toISOString();
    const cur = useMarketing.getState().details[hubId];
    const localCreative: AdCreative = {
      id: `cr-${Date.now().toString(36)}`,
      code: `AD-${130 + (cur?.creatives.length ?? 0)}`,
      title: input.title || "New ad creative",
      stage: input.stage || "brief",
      format: input.format || "UGC Video",
      productionMode: input.productionMode || "ugc",
      angle: input.angle || "",
      owner: input.owner || "@marketing",
      creator: input.creator || "Unassigned",
      ratios: input.ratios?.length ? input.ratios : ["9:16", "4:5"],
      platforms: input.platforms?.length ? input.platforms : ["meta", "tiktok"],
      parentId: input.parentId ?? null,
      iterationNote: input.iterationNote || "",
      landingUrl:
        input.landingUrl || `https://${cur?.domain || "bolsterbuilt.com"}/demo`,
      cta: input.cta || "Book walkthrough",
      hooks: input.hooks || [],
      shots: input.shots || [],
      metrics: {
        spendUsd: 0,
        revenueUsd: 0,
        roas: 0,
        cpaUsd: 0,
        ctr: 0,
        hookRate: 0,
        holdRate: 0,
        frequency: 0,
        conversions: 0,
      },
      updatedAt: now,
    };
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      creatives: [localCreative, ...h.creatives],
    }));
    try {
      const res = await call<{ hub: MarketingHub; creative: AdCreative }>(
        "POST",
        `/${encodeURIComponent(hubId)}/creatives`,
        input,
      );
      if (res?.hub) syncHubResponse(res.hub);
      return res?.creative ?? localCreative;
    } catch {
      return localCreative;
    }
  },

  updateCreative: async (
    hubId: string,
    cid: string,
    patch: Partial<AdCreative>,
  ) => {
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      creatives: h.creatives.map((c) =>
        c.id === cid
          ? { ...c, ...patch, updatedAt: new Date().toISOString() }
          : c,
      ),
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "PATCH",
        `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(cid)}`,
        patch,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local update
    }
  },

  iterateCreative: async (
    hubId: string,
    cid: string,
    mode: "hook_swap" | "body_remix" | "format_adapt" = "hook_swap",
  ) => {
    const cur = useMarketing.getState().details[hubId];
    const target = cur?.creatives.find((c) => c.id === cid);
    if (!target) return null;
    try {
      const res = await call<{ hub: MarketingHub; creative: AdCreative }>(
        "POST",
        `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(cid)}/iterate`,
        { mode },
      );
      if (res?.hub) syncHubResponse(res.hub);
      toast.success(`Created ${res.creative.code} iteration in Script stage`);
      return res.creative;
    } catch {
      const child = await marketingApi.createCreative(hubId, {
        ...target,
        title: `${target.code} · ${mode === "body_remix" ? "Body Remix" : "Hook Swap v2"}`,
        stage: "script",
        parentId: target.id,
        iterationNote: `Iterated from ${target.code} (${target.metrics.hookRate}% hook / ${target.metrics.holdRate}% hold)`,
      });
      toast.success(`Created ${child.code} iteration in Script stage`);
      return child;
    }
  },

  launchCreative: async (
    hubId: string,
    cid: string,
    platforms: AdPlatformId[],
    dailyBudgetUsd: number,
  ) => {
    const cur = useMarketing.getState().details[hubId];
    const target = cur?.creatives.find((c) => c.id === cid);
    if (!cur || !target) return;
    try {
      const res = await call<{ hub: MarketingHub; escalation?: unknown }>(
        "POST",
        `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(cid)}/launch`,
        { platforms, dailyBudgetUsd },
      );
      if (res?.hub) syncHubResponse(res.hub);
      if (res?.escalation) {
        void useGovernanceStore.getState().refresh();
        toast.message(
          `Launched paused — queued in Needs you (exceeds $${cur.autoScaleLimitUsd}/day auto-cap)`,
        );
      } else {
        toast.success(
          `Launched ${target.code} across ${platforms.join(", ").toUpperCase()}`,
        );
      }
    } catch {
      const overCap = dailyBudgetUsd > cur.autoScaleLimitUsd;
      const newCampaigns: AdCampaign[] = platforms.map((p) => ({
        id: `cmp-${Date.now().toString(36)}-${p}`,
        name: `${p.toUpperCase()} · ${target.code} ${target.title.slice(0, 30)}`,
        platform: p,
        objective: "Conversions",
        status: overCap ? "paused" : "active",
        dailyBudgetUsd,
        spendUsd: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
        revenueUsd: 0,
        platformRoas: 0,
        attributedRoas: 0,
        cpaUsd: 0,
        creativeIds: [target.id],
      }));
      useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
        ...h,
        creatives: h.creatives.map((c) =>
          c.id === cid ? { ...c, stage: "live", platforms } : c,
        ),
        campaigns: [...newCampaigns, ...h.campaigns],
      }));
      if (overCap) {
        void useGovernanceStore.getState().createEscalation({
          originAgentId: "marketing",
          kind: "Ad launch",
          scope: "#growth",
          toolName: "marketing.launch_campaign",
          appName: platforms.join(" / ").toUpperCase(),
          title: `Launch ${target.code} at $${dailyBudgetUsd}/day across ${platforms.join(", ")}`,
        });
        toast.message(
          `Budget exceeds $${cur.autoScaleLimitUsd}/day — sent to Needs you`,
        );
      } else {
        toast.success(`Launched ${target.code} live`);
      }
    }
  },

  createCampaign: async (
    hubId: string,
    input: {
      name: string;
      platform: AdPlatformId;
      objective: string;
      dailyBudgetUsd: number;
    },
  ) => {
    const localCmp: AdCampaign = {
      id: `cmp-${Date.now().toString(36)}`,
      name: input.name,
      platform: input.platform,
      objective: input.objective,
      status: "active",
      dailyBudgetUsd: input.dailyBudgetUsd,
      spendUsd: 0,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      revenueUsd: 0,
      platformRoas: 0,
      attributedRoas: 0,
      cpaUsd: 0,
      creativeIds: [],
    };
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      campaigns: [localCmp, ...h.campaigns],
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/campaigns`,
        input,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  updateCampaign: async (
    hubId: string,
    cmpId: string,
    patch: Partial<AdCampaign>,
  ) => {
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      campaigns: h.campaigns.map((c) =>
        c.id === cmpId ? { ...c, ...patch } : c,
      ),
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "PATCH",
        `/${encodeURIComponent(hubId)}/campaigns/${encodeURIComponent(cmpId)}`,
        patch,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  bulkCampaigns: async (
    hubId: string,
    ids: string[],
    op: "pause" | "enable" | "scale_15",
  ) => {
    const setIds = new Set(ids);
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      campaigns: h.campaigns.map((c) => {
        if (!setIds.has(c.id)) return c;
        if (op === "pause") return { ...c, status: "paused" };
        if (op === "enable") return { ...c, status: "active" };
        return { ...c, dailyBudgetUsd: Math.round(c.dailyBudgetUsd * 1.15) };
      }),
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/campaigns/bulk`,
        { ids, op },
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  addSwipe: async (hubId: string, input: Partial<CompetitorSwipe>) => {
    const local: CompetitorSwipe = {
      id: `sw-${Date.now().toString(36)}`,
      brand: input.brand || "Competitor",
      platform: input.platform || "meta",
      format: input.format || "UGC Video",
      daysActive: input.daysActive || 14,
      hookText: input.hookText || "",
      angle: input.angle || "",
      landingUrl: input.landingUrl || "",
      notes: input.notes || "",
      savedAt: new Date().toISOString(),
    };
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      swipes: [local, ...h.swipes],
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/swipes`,
        input,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  swipeToBrief: async (hubId: string, swipeId: string) => {
    const cur = useMarketing.getState().details[hubId];
    const sw = cur?.swipes.find((s) => s.id === swipeId);
    if (!sw) return;
    try {
      const res = await call<{ hub: MarketingHub; creative: AdCreative }>(
        "POST",
        `/${encodeURIComponent(hubId)}/swipes/${encodeURIComponent(swipeId)}/to-brief`,
        {},
      );
      if (res?.hub) syncHubResponse(res.hub);
      toast.success(`Brief ${res.creative.code} added to Factory`);
    } catch {
      await marketingApi.createCreative(hubId, {
        title: `Counter ${sw.brand} · ${sw.angle || sw.format}`,
        format: sw.format,
        angle: sw.angle || sw.hookText,
        platforms: [sw.platform],
      });
      toast.success("Brief added to Factory");
    }
  },

  addObjection: async (hubId: string, input: Partial<BuyerObjection>) => {
    const local: BuyerObjection = {
      id: `obj-${Date.now().toString(36)}`,
      source: input.source || "Customer feedback",
      quote: input.quote || "",
      bucket: input.bucket || "Objection",
      frequency: input.frequency || 1,
      briefCount: 0,
    };
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      objections: [local, ...h.objections],
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/objections`,
        input,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  objectionToBrief: async (hubId: string, objId: string) => {
    const cur = useMarketing.getState().details[hubId];
    const obj = cur?.objections.find((o) => o.id === objId);
    if (!obj) return;
    try {
      const res = await call<{ hub: MarketingHub; creative: AdCreative }>(
        "POST",
        `/${encodeURIComponent(hubId)}/objections/${encodeURIComponent(objId)}/to-brief`,
        {},
      );
      if (res?.hub) syncHubResponse(res.hub);
      toast.success(`Brief ${res.creative.code} created from objection`);
    } catch {
      await marketingApi.createCreative(hubId, {
        title: `Objection Buster · ${obj.bucket}`,
        angle: obj.quote,
        platforms: ["meta", "tiktok"],
      });
      toast.success("Brief created from objection");
    }
  },

  addPartner: async (hubId: string, input: Partial<AffiliatePartner>) => {
    const code =
      (input.code || input.name || "partner")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 16) || `ref${Date.now().toString(36)}`;
    const local: AffiliatePartner = {
      id: `pt-${Date.now().toString(36)}`,
      name: input.name || "New partner",
      email: input.email || "",
      kind: input.kind || "affiliate",
      tier: input.tier || `${input.commissionPct ?? 20}% recurring`,
      code,
      commissionPct: input.commissionPct ?? 20,
      clicks: 0,
      signups: 0,
      conversions: 0,
      revenueUsd: 0,
      unpaidCommissionUsd: 0,
      paidCommissionUsd: 0,
      status: "active",
    };
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      partners: [local, ...h.partners],
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/partners`,
        input,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  queuePartnerPayout: async (hubId: string, partnerId: string) => {
    const cur = useMarketing.getState().details[hubId];
    const partner = cur?.partners.find((p) => p.id === partnerId);
    if (!partner || partner.unpaidCommissionUsd <= 0) return;
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      partners: h.partners.map((p) =>
        p.id === partnerId ? { ...p, status: "payout_queued" } : p,
      ),
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/partners/${encodeURIComponent(partnerId)}/payout`,
        {},
      );
      if (res?.hub) syncHubResponse(res.hub);
      void useGovernanceStore.getState().refresh();
      toast.success(
        `Queued $${partner.unpaidCommissionUsd.toLocaleString()} payout to ${partner.name} in Needs you`,
      );
    } catch {
      await useGovernanceStore.getState().createEscalation({
        originAgentId: "finance",
        category: "financial",
        kind: "Affiliate payout",
        scope: "#growth",
        toolName: "stripe.payout_partner",
        appName: "Stripe Connect",
        title: `Approve $${partner.unpaidCommissionUsd.toLocaleString()} affiliate payout to ${partner.name}`,
        financial: true,
      });
      toast.success(`Payout routed to Needs you (financial approval locked)`);
    }
  },

  toggleRule: async (hubId: string, ruleId: string, enabled: boolean) => {
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      rules: h.rules.map((r) => (r.id === ruleId ? { ...r, enabled } : r)),
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "PATCH",
        `/${encodeURIComponent(hubId)}/rules/${encodeURIComponent(ruleId)}`,
        { enabled },
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  addRule: async (hubId: string, input: Partial<AdAutomationRule>) => {
    const local: AdAutomationRule = {
      id: `rl-${Date.now().toString(36)}`,
      name: input.name || "New rule",
      enabled: true,
      platforms: input.platforms || ["meta", "google", "bing", "x"],
      condition: input.condition || "Custom performance guardrail",
      metric: input.metric || "roas_above",
      threshold: input.threshold ?? 3.5,
      minSpendUsd: input.minSpendUsd ?? 300,
      action: input.action || "scale_budget_20",
      requireApproval: input.requireApproval ?? true,
      lastTriggeredAt: null,
      triggerCount: 0,
    };
    useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
      ...h,
      rules: [local, ...h.rules],
    }));
    try {
      const res = await call<{ hub: MarketingHub }>(
        "POST",
        `/${encodeURIComponent(hubId)}/rules`,
        input,
      );
      if (res?.hub) syncHubResponse(res.hub);
    } catch {
      // Keep local
    }
  },

  evaluateRules: async (hubId: string): Promise<AdRuleRun | null> => {
    try {
      const res = await call<{ hub: MarketingHub; run: AdRuleRun }>(
        "POST",
        `/${encodeURIComponent(hubId)}/rules/evaluate`,
        {},
      );
      if (res?.hub) syncHubResponse(res.hub);
      void useGovernanceStore.getState().refresh();
      toast.success(
        res.run.triggered > 0
          ? `Optimizer executed ${res.run.triggered} cross-channel actions`
          : "All campaigns and creatives within guardrails",
      );
      return res.run;
    } catch {
      // Offline demo evaluation
      const cur = useMarketing.getState().details[hubId];
      if (!cur) return null;
      const now = new Date().toISOString();
      const actions: AdRuleRun["actions"] = [];
      useMarketing.getState().applyLocalUpdate(hubId, (h) => ({
        ...h,
        creatives: h.creatives.map((c) => {
          if (
            c.stage === "live" &&
            c.metrics.spendUsd >= 300 &&
            c.metrics.roas < 1.5
          ) {
            actions.push({
              ruleId: "rl-1",
              ruleName: "Kill bleeder creatives",
              target: `${c.code} · ${c.title}`,
              action: "Moved to Killed (low ROAS bleeder)",
              at: now,
            });
            return { ...c, stage: "killed" };
          }
          return c;
        }),
        ruleRuns: [
          {
            id: `run-${Date.now().toString(36)}`,
            at: now,
            triggered: actions.length,
            actions,
          },
          ...h.ruleRuns,
        ].slice(0, 20),
      }));
      toast.success(
        actions.length > 0
          ? `Optimizer executed ${actions.length} actions`
          : "All campaigns within guardrails",
      );
      return { id: "local", at: now, triggered: actions.length, actions };
    }
  },

  syncAccounts: async (hubId: string, accountId?: string) => {
    try {
      const res = await call<{
        hub: MarketingHub;
        synced: Array<{ platform: string; emqScore: number }>;
      }>("POST", `/${encodeURIComponent(hubId)}/accounts/sync`, {
        accountId: accountId ?? null,
      });
      if (res?.hub) syncHubResponse(res.hub);
      toast.success(
        `Synced ${res?.synced?.length ?? 0} ad network${(res?.synced?.length ?? 0) === 1 ? "" : "s"}`,
      );
      return res;
    } catch {
      toast.error("Sync failed");
      return null;
    }
  },

  importSwipeUrl: async (hubId: string, url: string) => {
    const res = await call<{ hub: MarketingHub; swipe: CompetitorSwipe }>(
      "POST",
      `/${encodeURIComponent(hubId)}/swipes/import-url`,
      { url },
    );
    if (res?.hub) syncHubResponse(res.hub);
    toast.success(`Saved swipe from ${res.swipe.brand}`);
    return res.swipe;
  },

  uploadCreativeMedia: async (
    hubId: string,
    creativeId: string,
    payload:
      | {
          filename: string;
          mimeType: string;
          dataBase64: string;
          durationSec?: number;
          role?: string;
        }
      | {
          files: Array<{
            filename: string;
            mimeType: string;
            dataBase64: string;
            durationSec?: number;
            role?: string;
          }>;
        },
  ) => {
    const res = await call<{
      hub: MarketingHub;
      media: CreativeMedia;
      assets?: CreativeMedia[];
    }>(
      "POST",
      `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(creativeId)}/media`,
      payload,
    );
    if (res?.hub) syncHubResponse(res.hub);
    const count = res.assets?.length ?? 1;
    toast.success(
      count > 1
        ? `Uploaded ${count} takes (${res.media.storage ?? "local"})`
        : `Uploaded ${res.media.filename}`,
    );
    return res.media;
  },

  generateMediaAsset: async (
    hubId: string,
    creativeId: string,
    opts: { provider: AiMediaProviderId; ratio?: string; prompt?: string },
  ) => {
    const res = await call<{
      hub: MarketingHub;
      asset: CreativeMedia;
      provider: AiMediaProviderId;
      mode: string;
      status: string;
    }>(
      "POST",
      `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(creativeId)}/generate-media`,
      opts,
    );
    if (res?.hub) syncHubResponse(res.hub);
    const label =
      opts.provider === "nano_banana"
        ? "Nano Banana"
        : opts.provider === "veo"
          ? "Veo"
          : "HeyGen";
    toast.success(
      res.mode === "live"
        ? `Generated ${label} asset (${res.status})`
        : `Generated ${label} brand preview (${opts.ratio ?? "9:16"})`,
    );
    return res;
  },

  addComment: async (
    hubId: string,
    creativeId: string,
    input: { sec: number; text: string; author?: string },
  ) => {
    const res = await call<{ hub: MarketingHub; comment: CreativeComment }>(
      "POST",
      `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(creativeId)}/comments`,
      input,
    );
    if (res?.hub) syncHubResponse(res.hub);
    return res.comment;
  },

  toggleCommentResolved: async (
    hubId: string,
    creativeId: string,
    commentId: string,
    resolved: boolean,
  ) => {
    const res = await call<{ hub: MarketingHub }>(
      "PATCH",
      `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(creativeId)}/comments/${encodeURIComponent(commentId)}`,
      { resolved },
    );
    if (res?.hub) syncHubResponse(res.hub);
  },

  generateCreativeVariants: async (hubId: string, creativeId: string) => {
    const res = await call<{
      hub: MarketingHub;
      generated: number;
      ratios: string[];
    }>(
      "POST",
      `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(creativeId)}/generate`,
      {},
    );
    if (res?.hub) syncHubResponse(res.hub);
    toast.success(
      `Generated ${res.generated} AI hooks · ${res.ratios.join(" / ")}`,
    );
    return res;
  },

  bulkLaunchCreative: async (
    hubId: string,
    creativeId: string,
    opts: {
      platforms: AdPlatformId[];
      ratios: string[];
      dailyBudgetUsd: number;
      audience: string;
      bidStrategy: string;
    },
  ) => {
    const res = await call<{
      hub: MarketingHub;
      totalAds: number;
      campaignsCreated: number;
      needsApproval: boolean;
    }>(
      "POST",
      `/${encodeURIComponent(hubId)}/creatives/${encodeURIComponent(creativeId)}/bulk-launch`,
      opts,
    );
    if (res?.hub) syncHubResponse(res.hub);
    if (res?.needsApproval) {
      void useGovernanceStore.getState().refresh();
      toast.message(
        `Queued ${res.totalAds} ads in Needs you (above daily cap)`,
      );
    } else {
      toast.success(
        `Launched ${res.totalAds} ads across ${res.campaignsCreated} networks`,
      );
    }
    return res;
  },

  fireTestConversion: async (
    hubId: string,
    opts?: {
      platform?: AdPlatformId;
      revenueUsd?: number;
      includePartner?: boolean;
    },
  ) => {
    const res = await call<{
      hub: MarketingHub;
      emqScore: number;
      events: MarketingEvent[];
    }>("POST", `/${encodeURIComponent(hubId)}/events/test`, opts ?? {});
    if (res?.hub) syncHubResponse(res.hub);
    useMarketing.setState((s) => ({
      eventsByHub: {
        ...s.eventsByHub,
        [hubId]: { events: res.events ?? [], avgEmq: res.emqScore ?? 9.1 },
      },
    }));
    toast.success(
      `Attributed $${opts?.revenueUsd ?? 495} · EMQ ${res.emqScore}`,
    );
    return res;
  },

  setSchedulerCadence: async (hubId: string, cadence: OptimizerCadence) => {
    const res = await call<{ hub: MarketingHub; cadence: OptimizerCadence }>(
      "PATCH",
      `/${encodeURIComponent(hubId)}/scheduler`,
      { cadence },
    );
    if (res?.hub) syncHubResponse(res.hub);
    toast.success(
      cadence === "manual"
        ? "Auto-optimizer set to manual"
        : cadence === "hourly"
          ? "Auto-optimizer running hourly"
          : `Auto-optimizer running every ${cadence}`,
    );
  },

  bulkCreatives: async (
    hubId: string,
    ids: string[],
    action: "approve" | "kill" | "clone_v2" | "bulk_launch",
  ) => {
    const res = await call<{
      hub: MarketingHub;
      affected: number;
      totalAdsLaunched: number;
    }>("POST", `/${encodeURIComponent(hubId)}/creatives/bulk`, {
      ids,
      action,
    });
    if (res?.hub) syncHubResponse(res.hub);
    const msg =
      action === "approve"
        ? `Advanced ${ids.length} creative${ids.length === 1 ? "" : "s"}`
        : action === "kill"
          ? `Killed ${ids.length} creative${ids.length === 1 ? "" : "s"}`
          : action === "clone_v2"
            ? `Cloned ${ids.length} v2 hook swap${ids.length === 1 ? "" : "s"}`
            : `Launched ${res.totalAdsLaunched} ads across ${ids.length} concept${ids.length === 1 ? "" : "s"}`;
    toast.success(msg);
    return res;
  },

  startOAuth: async (hubId: string, platform: AdPlatformId) => {
    const callbackOrigin =
      resolveControlPlaneBaseUrl(
        useBolsterHqStore.getState().controlPlaneUrl,
      ) || "http://127.0.0.1:4152";
    const res = await call<{
      ok: boolean;
      configured: boolean;
      authorizeUrl: string | null;
      missingEnvVars: string[];
      redirectUri: string;
      state: string;
    }>("POST", `/${encodeURIComponent(hubId)}/oauth/start`, {
      platform,
      callbackOrigin,
      returnUrl:
        typeof window !== "undefined" ? window.location.href : callbackOrigin,
    });
    if (res.configured && res.authorizeUrl && typeof window !== "undefined") {
      window.open(
        res.authorizeUrl,
        "_blank",
        "noopener,noreferrer,width=620,height=740",
      );
      toast.message(`Opened ${platform.toUpperCase()} OAuth window`);
    } else if (res.missingEnvVars?.length) {
      toast.message(
        `Set ${res.missingEnvVars.join(", ")} for live OAuth — or paste token below`,
      );
    }
    return res;
  },

  updatePartner: async (
    hubId: string,
    partnerId: string,
    patch: { stripeConnectAccountId?: string; commissionPct?: number },
  ) => {
    const res = await call<{ hub: MarketingHub }>(
      "PATCH",
      `/${encodeURIComponent(hubId)}/partners/${encodeURIComponent(partnerId)}`,
      patch,
    );
    if (res?.hub) syncHubResponse(res.hub);
    toast.success("Updated partner");
  },

  saveIntegrationCredentials: async (
    hubId: string,
    payload: Record<string, unknown>,
  ) => {
    const res = await call<{ hub: MarketingHub }>(
      "POST",
      `/${encodeURIComponent(hubId)}/integrations/credentials`,
      payload,
    );
    if (res?.hub) syncHubResponse(res.hub);
    toast.success("Saved encrypted credentials to Vault");
  },

  fireTestStripeInvoice: async (hubId: string, revenueUsd = 790) => {
    const res = await call<{
      hub: MarketingHub;
      emqScore: number;
      events: MarketingEvent[];
    }>("POST", `/${encodeURIComponent(hubId)}/webhooks/stripe/test`, {
      revenueUsd,
    });
    if (res?.hub) syncHubResponse(res.hub);
    useMarketing.setState((s) => ({
      eventsByHub: {
        ...s.eventsByHub,
        [hubId]: { events: res.events ?? [], avgEmq: res.emqScore ?? 9.5 },
      },
    }));
    toast.success(
      `Stripe invoice.paid ($${revenueUsd}) attributed · EMQ ${res.emqScore}`,
    );
    return res;
  },
};
